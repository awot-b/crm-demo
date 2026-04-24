import { CommonModule, CurrencyPipe } from '@angular/common';
import { CdkDragDrop, DragDropModule, moveItemInArray, transferArrayItem } from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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

interface WindowedKanbanColumn extends KanbanColumn {
  start: number;
  end: number;
  visible: ContactRecord[];
  topPaddingPx: number;
  bottomPaddingPx: number;
}

const ORDER_STEP = 1024;
const PERSIST_BATCH_DELAY_MS = 180;

@Component({
  selector: 'app-pipeline-board-page',
  standalone: true,
  imports: [CommonModule, FormsModule, DragDropModule, CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pipeline-board-page.component.html',
  styleUrl: './pipeline-board-page.component.css'
})
export class PipelineBoardPageComponent {
  private readonly store = inject(PortfolioStoreService);
  private readonly destroyRef = inject(DestroyRef);

  readonly contacts = this.store.contacts;
  readonly summary = this.store.summary;
  readonly hydrated = this.store.hydrated;

  readonly query = signal('');
  readonly ownerFilter = signal<OwnerFilter>('all');
  readonly selectedContactId = signal<string | null>(null);
  readonly selectedContact = signal<ContactRecord | null>(null);

  readonly cardHeightPx = 96;
  readonly columnHeightPx = 560;
  private readonly windowSize = 54;
  private readonly windowOverscan = 10;
  private readonly windowCapacity = this.windowSize + this.windowOverscan * 2;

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

  readonly stageWindowStart = signal<Record<LeadStage, number>>({
    'initial-contact': 0,
    qualified: 0,
    proposal: 0,
    negotiation: 0,
    'closed-won': 0,
    'closed-lost': 0
  });

  readonly windowedColumns = computed<WindowedKanbanColumn[]>(() => {
    const startByStage = this.stageWindowStart();
    const columns = this.kanbanColumns();

    return columns.map((column) => {
      const total = column.contacts.length;
      const rawStart = startByStage[column.stage] ?? 0;
      const maxStart = Math.max(0, total - this.windowCapacity);
      const start = clamp(rawStart, 0, maxStart);
      const end = Math.min(total, start + this.windowCapacity);
      const visible = column.contacts.slice(start, end);

      return {
        ...column,
        start,
        end,
        visible,
        topPaddingPx: start * this.cardHeightPx,
        bottomPaddingPx: Math.max(0, total - end) * this.cardHeightPx
      };
    });
  });

  readonly filteredCount = computed(() =>
    this.kanbanColumns().reduce((sum, column) => sum + column.total, 0)
  );

  readonly dropListIds = computed(() => this.stageOptions.map((stage) => this.dropListId(stage.value)));

  private readonly ownerSyncKey = computed(() => this.contacts().length);
  private readonly boardSyncKey = computed(
    () => `${this.query().trim().toLowerCase()}::${this.ownerFilter()}::${this.contacts().length}`
  );

  private readonly pendingMoves = new Map<
    string,
    { id: string; stage: LeadStage; stageOrder: number }
  >();
  private flushHandle: ReturnType<typeof setTimeout> | null = null;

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

    // Keep board signal synced to filters only.
    effect(() => {
      this.boardSyncKey();
      this.flushPendingMoves();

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

    this.destroyRef.onDestroy(() => {
      if (this.flushHandle !== null) {
        clearTimeout(this.flushHandle);
        this.flushHandle = null;
      }
      this.flushPendingMoves();
    });
  }

  setOwnerFilter(value: OwnerFilter): void {
    this.ownerFilter.set(value);
  }

  onStageScroll(stage: LeadStage, event: Event): void {
    const el = event.target as HTMLElement | null;
    if (!el) {
      return;
    }

    const total = this.kanbanColumns().find((column) => column.stage === stage)?.contacts.length ?? 0;
    const maxStart = Math.max(0, total - this.windowCapacity);
    const nextStart = clamp(
      Math.floor(el.scrollTop / this.cardHeightPx) - this.windowOverscan,
      0,
      maxStart
    );
    this.stageWindowStart.update((state) => {
      if (state[stage] === nextStart) {
        return state;
      }
      return {
        ...state,
        [stage]: nextStart
      };
    });
  }

  onKanbanDrop(
    event: CdkDragDrop<WindowedKanbanColumn, WindowedKanbanColumn, ContactRecord>
  ): void {
    const sourceWindow = event.previousContainer.data;
    const targetWindow = event.container.data;
    const dragged = event.item.data;

    if (!sourceWindow || !targetWindow || !dragged) {
      return;
    }

    const currentColumns = this.kanbanColumns();
    const sourceColumnIndex = currentColumns.findIndex((column) => column.stage === sourceWindow.stage);
    const targetColumnIndex = currentColumns.findIndex((column) => column.stage === targetWindow.stage);

    if (sourceColumnIndex < 0 || targetColumnIndex < 0) {
      return;
    }

    const nextColumns = [...currentColumns];
    const sourceOriginal = currentColumns[sourceColumnIndex];
    const targetOriginal = currentColumns[targetColumnIndex];
    const sameColumn = sourceColumnIndex === targetColumnIndex;

    const sourceContacts = [...sourceOriginal.contacts];
    const targetContacts = sameColumn ? sourceContacts : [...targetOriginal.contacts];

    const sourceAbsoluteIndex = sourceContacts.findIndex((contact) => contact.id === dragged.id);
    if (sourceAbsoluteIndex < 0) {
      return;
    }

    const targetAbsoluteIndex = clamp(
      targetWindow.start + event.currentIndex,
      0,
      targetContacts.length
    );

    if (sameColumn && sourceAbsoluteIndex === targetAbsoluteIndex) {
      return;
    }

    if (sameColumn) {
      moveItemInArray(targetContacts, sourceAbsoluteIndex, targetAbsoluteIndex);
    } else {
      transferArrayItem(sourceContacts, targetContacts, sourceAbsoluteIndex, targetAbsoluteIndex);
    }

    const movedIndex = targetContacts.findIndex((contact) => contact.id === dragged.id);
    if (movedIndex < 0) {
      return;
    }

    const prev = movedIndex > 0 ? targetContacts[movedIndex - 1] : null;
    const next = movedIndex < targetContacts.length - 1 ? targetContacts[movedIndex + 1] : null;
    const stageOrder = this.pickStageOrder(prev?.stageOrder ?? null, next?.stageOrder ?? null);

    const movedContact: ContactRecord = {
      ...targetContacts[movedIndex],
      stage: targetOriginal.stage,
      stageOrder
    };

    targetContacts[movedIndex] = movedContact;

    if (sameColumn) {
      nextColumns[sourceColumnIndex] = {
        ...sourceOriginal,
        contacts: targetContacts
      };
    } else {
      nextColumns[sourceColumnIndex] = {
        ...sourceOriginal,
        total: sourceOriginal.total - 1,
        contacts: sourceContacts
      };

      nextColumns[targetColumnIndex] = {
        ...targetOriginal,
        total: targetOriginal.total + 1,
        contacts: targetContacts
      };
    }

    this.kanbanColumns.set(nextColumns);
    this.selectedContactId.set(movedContact.id);
    this.selectedContact.set(movedContact);
    this.queueMovePersistence(movedContact);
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

  private queueMovePersistence(contact: ContactRecord): void {
    this.pendingMoves.set(contact.id, {
      id: contact.id,
      stage: contact.stage,
      stageOrder: contact.stageOrder
    });

    if (this.flushHandle !== null) {
      return;
    }

    this.flushHandle = setTimeout(() => {
      this.flushHandle = null;
      this.flushPendingMoves();
    }, PERSIST_BATCH_DELAY_MS);
  }

  private flushPendingMoves(): void {
    if (this.pendingMoves.size === 0) {
      return;
    }

    const moves = [...this.pendingMoves.values()];
    this.pendingMoves.clear();
    this.store.moveContactsBulk(moves);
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
