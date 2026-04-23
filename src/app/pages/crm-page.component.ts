import { CommonModule, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ContactRecord,
  CreateContactInput,
  CreateInteractionInput,
  InteractionDirection,
  InteractionOutcome,
  InteractionType,
  LeadStage
} from '../core/models';
import { PortfolioStoreService } from '../core/portfolio-store.service';
import { ContactFormComponent } from '../shared/contact-form.component';
import { ModalComponent } from '../shared/modal.component';

type StageFilter = LeadStage | 'all';
type OwnerFilter = 'all' | string;

interface InteractionDraft {
  type: InteractionType;
  direction: InteractionDirection;
  outcome: InteractionOutcome;
  subject: string;
  summary: string;
  openedTicketId: string;
}

@Component({
  selector: 'app-crm-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DatePipe,
    ScrollingModule,
    RouterLink,
    ModalComponent,
    ContactFormComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './crm-page.component.html',
  styleUrl: './crm-page.component.css'
})
export class CrmPageComponent {
  private readonly store = inject(PortfolioStoreService);

  readonly contacts = this.store.contacts;
  readonly hydrated = this.store.hydrated;
  readonly storageEngine = this.store.storageEngine;
  readonly contactCount = this.store.contactCount;
  readonly summary = this.store.summary;

  readonly query = signal('');
  readonly stageFilter = signal<StageFilter>('all');
  readonly ownerFilter = signal<OwnerFilter>('all');
  readonly selectedContactId = signal<string | null>(null);

  readonly createModalOpen = signal(false);
  readonly interactionModalOpen = signal(false);
  readonly interactionDraft = signal<InteractionDraft>(this.createInteractionDraft());

  readonly viewportHeightPx = 620;
  readonly rowHeightPx = 84;

  readonly stageOptions: Array<{ value: LeadStage; label: string }> = [
    { value: 'initial-contact', label: 'Initial Contact' },
    { value: 'qualified', label: 'Qualified' },
    { value: 'proposal', label: 'Proposal' },
    { value: 'negotiation', label: 'Negotiation' },
    { value: 'closed-won', label: 'Closed Won' },
    { value: 'closed-lost', label: 'Closed Lost' }
  ];

  readonly interactionTypeOptions: Array<{ value: InteractionType; label: string }> = [
    { value: 'email', label: 'Email' },
    { value: 'call', label: 'Call' },
    { value: 'meeting', label: 'Meeting' },
    { value: 'support-ticket', label: 'Support Ticket' }
  ];

  readonly outcomeOptions: Array<{ value: InteractionOutcome; label: string }> = [
    { value: 'positive', label: 'Positive' },
    { value: 'neutral', label: 'Neutral' },
    { value: 'negative', label: 'Negative' }
  ];

  private readonly filterMemo = memoizeFilter();
  private readonly mapMemo = memoizeContactMap();

  readonly ownerOptions = computed(() => {
    const owners = new Set<string>();
    for (const contact of this.contacts()) {
      owners.add(contact.owner);
    }
    return [...owners].sort((a, b) => a.localeCompare(b));
  });

  readonly filteredContacts = computed(() =>
    this.filterMemo(
      this.contacts(),
      this.query().trim().toLowerCase(),
      this.stageFilter(),
      this.ownerFilter()
    )
  );

  readonly selectedContact = computed(() => {
    const selectedId = this.selectedContactId();
    if (!selectedId) {
      return null;
    }

    return this.mapMemo(this.contacts()).get(selectedId) ?? null;
  });

  readonly selectedInteractions = computed(() => {
    const selected = this.selectedContact();
    if (!selected) {
      return [];
    }

    return this.store.interactionsForContact(selected.id);
  });

  readonly stageCounts = computed(() => {
    const counts: Record<LeadStage, number> = {
      'initial-contact': 0,
      qualified: 0,
      proposal: 0,
      negotiation: 0,
      'closed-won': 0,
      'closed-lost': 0
    };

    for (const contact of this.contacts()) {
      counts[contact.stage] += 1;
    }

    return counts;
  });

  setStageFilter(value: StageFilter): void {
    this.stageFilter.set(value);
  }

  setOwnerFilter(value: OwnerFilter): void {
    this.ownerFilter.set(value);
  }

  selectContact(contactId: string): void {
    this.selectedContactId.set(contactId);
  }

  stageLabel(stage: LeadStage): string {
    return this.store.stageLabel(stage);
  }

  openCreateModal(): void {
    this.createModalOpen.set(true);
  }

  closeCreateModal(): void {
    this.createModalOpen.set(false);
  }

  addContact(input: CreateContactInput): void {
    this.store.addContact(input);
    this.closeCreateModal();
  }

  openInteractionModal(): void {
    const selected = this.selectedContact();
    if (!selected) {
      return;
    }

    this.interactionDraft.set({
      ...this.createInteractionDraft(),
      subject: `Follow-up with ${selected.company}`
    });
    this.interactionModalOpen.set(true);
  }

  closeInteractionModal(): void {
    this.interactionModalOpen.set(false);
  }

  updateInteractionDraft(patch: Partial<InteractionDraft>): void {
    this.interactionDraft.update((draft) => ({ ...draft, ...patch }));
  }

  logInteraction(): void {
    const selected = this.selectedContact();
    const draft = this.interactionDraft();
    if (!selected || !draft.subject.trim() || !draft.summary.trim()) {
      return;
    }

    const payload: CreateInteractionInput = {
      contactId: selected.id,
      type: draft.type,
      direction: draft.direction,
      outcome: draft.outcome,
      subject: draft.subject,
      summary: draft.summary,
      openedTicketId: draft.openedTicketId,
      actor: selected.owner
    };

    this.store.addInteraction(payload);
    this.closeInteractionModal();
  }

  advance(contact: ContactRecord): void {
    this.store.advanceStage(contact.id);
  }

  regress(contact: ContactRecord): void {
    this.store.regressStage(contact.id);
  }

  closeWon(contact: ContactRecord): void {
    this.store.markClosedWon(contact.id);
  }

  closeLost(contact: ContactRecord): void {
    this.store.markClosedLost(contact.id);
  }

  trackByContactId(_index: number, contact: ContactRecord): string {
    return contact.id;
  }

  trackByStageOption(_index: number, option: { value: LeadStage; label: string }): string {
    return option.value;
  }

  trackByInteractionId(_index: number, interaction: { id: string }): string {
    return interaction.id;
  }

  private createInteractionDraft(): InteractionDraft {
    return {
      type: 'email',
      direction: 'outbound',
      outcome: 'neutral',
      subject: '',
      summary: '',
      openedTicketId: ''
    };
  }
}

function memoizeFilter(): (
  contacts: ContactRecord[],
  query: string,
  stage: StageFilter,
  owner: OwnerFilter
) => ContactRecord[] {
  let cachedContacts: ContactRecord[] | undefined;
  let cachedQuery = '';
  let cachedStage: StageFilter = 'all';
  let cachedOwner: OwnerFilter = 'all';
  let cachedResult: ContactRecord[] = [];

  return (
    contacts: ContactRecord[],
    query: string,
    stage: StageFilter,
    owner: OwnerFilter
  ): ContactRecord[] => {
    if (
      cachedContacts === contacts &&
      cachedQuery === query &&
      cachedStage === stage &&
      cachedOwner === owner
    ) {
      return cachedResult;
    }

    cachedResult = contacts.filter((contact) => {
      const matchesStage = stage === 'all' || contact.stage === stage;
      if (!matchesStage) {
        return false;
      }

      const matchesOwner = owner === 'all' || contact.owner === owner;
      if (!matchesOwner) {
        return false;
      }

      if (!query) {
        return true;
      }

      return `${contact.fullName} ${contact.email} ${contact.company} ${contact.phone} ${contact.city} ${contact.owner}`
        .toLowerCase()
        .includes(query);
    });

    cachedContacts = contacts;
    cachedQuery = query;
    cachedStage = stage;
    cachedOwner = owner;
    return cachedResult;
  };
}

function memoizeContactMap(): (contacts: ContactRecord[]) => Map<string, ContactRecord> {
  let cachedContacts: ContactRecord[] | undefined;
  let cachedMap = new Map<string, ContactRecord>();

  return (contacts: ContactRecord[]): Map<string, ContactRecord> => {
    if (cachedContacts === contacts) {
      return cachedMap;
    }

    cachedContacts = contacts;
    cachedMap = new Map<string, ContactRecord>(contacts.map((contact) => [contact.id, contact]));
    return cachedMap;
  };
}
