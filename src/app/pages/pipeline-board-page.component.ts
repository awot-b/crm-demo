import { CommonModule, CurrencyPipe } from '@angular/common';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import {
  ChangeDetectionStrategy,
  Component,
  QueryList,
  ViewChildren,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ContactRecord, LeadStage } from '../core/models';
import { PortfolioStoreService } from '../core/portfolio-store.service';

type OwnerFilter = 'all' | string;

interface KanbanColumn {
  stage: LeadStage;
  label: string;
  total: number;
  contacts: ContactRecord[];
}

const ORDER_STEP = 1024;

@Component({
  selector: 'app-pipeline-board-page',
  standalone: true,
  imports: [CommonModule, FormsModule, DragDropModule, ScrollingModule, CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pipeline-board-page.component.html',
  styleUrl: './pipeline-board-page.component.css'
})
export class PipelineBoardPageComponent {
  private readonly store = inject(PortfolioStoreService);
  @ViewChildren(CdkVirtualScrollViewport) private readonly stageViewports?: QueryList<CdkVirtualScrollViewport>;

  readonly contacts = this.store.contacts;
  readonly summary = this.store.summary;
  readonly hydrated = this.store.hydrated;

  readonly query = signal('');
  readonly ownerFilter = signal<OwnerFilter>('all');
  readonly selectedContactId = signal<string | null>(null);
  readonly selectedContact = signal<ContactRecord | null>(null);

  readonly cardHeightPx = 96;
  readonly columnHeightPx = 560;

  readonly stageOptions: Array<{ value: LeadStage; label: string }> = [
    { value: 'initial-contact', label: 'Initial Contact' },
    { value: 'qualified', label: 'Qualified' },
    { value: 'proposal', label: 'Proposal' },
    { value: 'negotiation', label: 'Negotiation' },
    { value: 'closed-won', label: 'Closed Won' },
    { value: 'closed-lost', label: 'Closed Lost' }
  ];

  readonly ownerOptions = signal<string[]>([]);
  readonly kanbanColumns = signal<KanbanColumn[]>(this.createEmptyColumns());
  readonly filteredCount = computed(() =>
    this.kanbanColumns().reduce((sum, column) => sum + column.total, 0)
  );

  readonly dropListIds = computed(() => this.stageOptions.map((stage) => this.dropListId(stage.value)));

  private readonly ownerSyncKey = computed(() => this.contacts().length);
  private readonly boardSyncKey = computed(
    () => `${this.query().trim().toLowerCase()}::${this.ownerFilter()}::${this.contacts().length}`
  );

  constructor() {
    effect(() => {
      this.ownerSyncKey();
      const contacts = untracked(() => this.contacts());
      const owners = new Set<string>();

      for (const contact of contacts) {
        owners.add(contact.owner);
      }

      this.ownerOptions.set([...owners].sort((a, b) => a.localeCompare(b)));
    });

    // Keep board signal synced to filters, but avoid rebuilding on every stage/order mutation.
    effect(() => {
      this.boardSyncKey();

      const contacts = untracked(() => this.contacts());
      const query = this.query().trim().toLowerCase();
      const owner = this.ownerFilter();
      this.kanbanColumns.set(this.buildColumns(contacts, query, owner));

      const selectedId = this.selectedContactId();
      if (!selectedId) {
        this.selectedContact.set(null);
        return;
      }

      const selected = findContactInColumns(this.kanbanColumns(), selectedId);
      this.selectedContact.set(selected);
    });
  }

  setOwnerFilter(value: OwnerFilter): void {
    this.ownerFilter.set(value);
  }

  onKanbanDrop(event: CdkDragDrop<KanbanColumn, KanbanColumn, ContactRecord>): void {
    const sourceColumn = event.previousContainer.data;
    const targetColumn = event.container.data;
    const dragged = event.item.data;

    if (!sourceColumn || !targetColumn || !dragged) {
      return;
    }

    const currentColumns = this.kanbanColumns();
    const sourceColumnIndex = currentColumns.findIndex((column) => column.stage === sourceColumn.stage);
    const targetColumnIndex = currentColumns.findIndex((column) => column.stage === targetColumn.stage);

    if (sourceColumnIndex < 0 || targetColumnIndex < 0) {
      return;
    }

    const sourceStart = this.viewportStartForList(event.previousContainer.id);
    const targetStart = this.viewportStartForList(event.container.id);
    const sourceIndex = sourceStart + event.previousIndex;
    const targetIndexRaw = targetStart + event.currentIndex;

    if (
      sourceColumnIndex === targetColumnIndex &&
      sourceIndex === targetIndexRaw
    ) {
      return;
    }

    const nextColumns = currentColumns.map((column) => ({
      ...column,
      contacts: [...column.contacts]
    }));

    const sourceContacts = nextColumns[sourceColumnIndex].contacts;
    const sourceSafeIndex = clamp(sourceIndex, 0, Math.max(0, sourceContacts.length - 1));
    const [removed] = sourceContacts.splice(sourceSafeIndex, 1);

    if (!removed) {
      return;
    }

    const targetContacts = nextColumns[targetColumnIndex].contacts;
    const targetIndex = clamp(targetIndexRaw, 0, targetContacts.length);

    const prev = targetIndex > 0 ? targetContacts[targetIndex - 1] : null;
    const next = targetIndex < targetContacts.length ? targetContacts[targetIndex] : null;
    const stageOrder = this.pickStageOrder(prev?.stageOrder ?? null, next?.stageOrder ?? null);

    const movedContact: ContactRecord = {
      ...removed,
      stage: nextColumns[targetColumnIndex].stage,
      stageOrder
    };

    targetContacts.splice(targetIndex, 0, movedContact);

    if (sourceColumnIndex !== targetColumnIndex) {
      nextColumns[sourceColumnIndex].total -= 1;
      nextColumns[targetColumnIndex].total += 1;
    }

    this.kanbanColumns.set(nextColumns);
    this.selectedContactId.set(movedContact.id);
    this.selectedContact.set(movedContact);

    this.store.moveContact(movedContact.id, movedContact.stage, movedContact.stageOrder);
  }

  selectContact(contact: ContactRecord): void {
    this.selectedContactId.set(contact.id);
    this.selectedContact.set(contact);
  }

  dropListId(stage: LeadStage): string {
    return `pipeline-stage-${stage}`;
  }

  trackByColumn(_index: number, column: KanbanColumn): LeadStage {
    return column.stage;
  }

  trackByContactId(_index: number, contact: ContactRecord): string {
    return contact.id;
  }

  private buildColumns(
    contacts: ContactRecord[],
    query: string,
    owner: OwnerFilter
  ): KanbanColumn[] {
    const buckets: Record<LeadStage, ContactRecord[]> = {
      'initial-contact': [],
      qualified: [],
      proposal: [],
      negotiation: [],
      'closed-won': [],
      'closed-lost': []
    };

    for (const contact of contacts) {
      if (owner !== 'all' && contact.owner !== owner) {
        continue;
      }

      if (query) {
        const haystack = `${contact.fullName} ${contact.email} ${contact.company} ${contact.owner}`.toLowerCase();
        if (!haystack.includes(query)) {
          continue;
        }
      }

      buckets[contact.stage].push(contact);
    }

    for (const stage of this.stageOptions) {
      buckets[stage.value].sort((a, b) => {
        if (a.stageOrder !== b.stageOrder) {
          return a.stageOrder - b.stageOrder;
        }

        if (a.leadScore !== b.leadScore) {
          return b.leadScore - a.leadScore;
        }

        return b.estimatedDealValue - a.estimatedDealValue;
      });
    }

    return this.stageOptions.map((stage) => ({
      stage: stage.value,
      label: stage.label,
      total: buckets[stage.value].length,
      contacts: buckets[stage.value]
    }));
  }

  private createEmptyColumns(): KanbanColumn[] {
    return this.stageOptions.map((stage) => ({
      stage: stage.value,
      label: stage.label,
      total: 0,
      contacts: []
    }));
  }

  private pickStageOrder(previous: number | null, next: number | null): number {
    if (previous !== null && next !== null) {
      const midpoint = (previous + next) / 2;
      if (Number.isFinite(midpoint) && midpoint > previous && midpoint < next) {
        return midpoint;
      }

      return previous + 1;
    }

    if (previous !== null) {
      return previous + ORDER_STEP;
    }

    if (next !== null) {
      return next - ORDER_STEP;
    }

    return 0;
  }

  private viewportStartForList(dropListId: string): number {
    const viewports = this.stageViewports;
    if (!viewports || !dropListId) {
      return 0;
    }

    const targetViewport = viewports.find(
      (viewport) => viewport.elementRef.nativeElement.getAttribute('data-drop-list-id') === dropListId
    );
    return targetViewport ? targetViewport.getRenderedRange().start : 0;
  }
}

function findContactInColumns(columns: KanbanColumn[], contactId: string): ContactRecord | null {
  for (const column of columns) {
    for (const contact of column.contacts) {
      if (contact.id === contactId) {
        return contact;
      }
    }
  }

  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
