import { Injectable, computed, signal } from '@angular/core';
import {
  BehaviorPatternPoint,
  ContactRecord,
  CreateContactInput,
  CreateInteractionInput,
  DashboardSummary,
  InteractionMixPoint,
  InteractionRecord,
  LeadStage,
  OwnerPerformancePoint,
  ReportChartPoint,
  StagePipelinePoint
} from './models';

interface CrmState {
  contacts: ContactRecord[];
  interactions: InteractionRecord[];
  hydrated: boolean;
  storage: 'indexeddb' | 'memory';
}

interface OwnerAggregate {
  owner: string;
  openLeads: number;
  wonDeals: number;
  lostDeals: number;
  pipelineValue: number;
}

interface ContactStageMove {
  id: string;
  stage: LeadStage;
  stageOrder: number;
}

interface CrmAnalytics {
  summary: DashboardSummary;
  pipeline: StagePipelinePoint[];
  interactionMix: InteractionMixPoint[];
  ownerPerformance: OwnerPerformancePoint[];
  behaviorPatterns: BehaviorPatternPoint[];
  pipelineChart: ReportChartPoint[];
  touchpointChart: ReportChartPoint[];
}

const TARGET_CONTACT_COUNT = 100_000;
const STORAGE_DB = 'full-crm-demo-db';
const STORAGE_DB_VERSION = 1;
const CONTACT_STORE = 'contacts';
const INTERACTION_STORE = 'interactions';
const STAGE_ORDER_STEP = 1024;

const STAGE_FLOW: LeadStage[] = [
  'initial-contact',
  'qualified',
  'proposal',
  'negotiation',
  'closed-won',
  'closed-lost'
];

const OPEN_STAGES = new Set<LeadStage>(['initial-contact', 'qualified', 'proposal', 'negotiation']);

const STAGE_LABELS: Record<LeadStage, string> = {
  'initial-contact': 'Initial Contact',
  qualified: 'Qualified',
  proposal: 'Proposal',
  negotiation: 'Negotiation',
  'closed-won': 'Closed Won',
  'closed-lost': 'Closed Lost'
};

const TOUCHPOINT_LABELS: Record<InteractionRecord['type'], string> = {
  email: 'Email',
  call: 'Call',
  meeting: 'Meeting',
  'support-ticket': 'Support Ticket'
};

const FIRST_NAMES = [
  'Amina',
  'Noah',
  'Liya',
  'Mason',
  'Sara',
  'Eli',
  'Hana',
  'Lucas',
  'Mia',
  'David',
  'Nora',
  'Abel',
  'Ruth',
  'Ben',
  'Tigist',
  'Yonas'
];

const LAST_NAMES = [
  'Bekele',
  'Nguyen',
  'Johnson',
  'Kim',
  'Alemu',
  'Garcia',
  'Patel',
  'Brown',
  'Ibrahim',
  'Miller',
  'Silva',
  'Chen'
];

const COMPANIES = [
  'Blue Cedar Logistics',
  'Vertex Foods',
  'Atlas Energy',
  'Summit Retail Group',
  'BrightCare Health',
  'Nova Learning Labs',
  'Orbit Mobility',
  'Pioneer AgriWorks',
  'Kite Commerce',
  'Echo Security'
];

const TITLES = [
  'Operations Manager',
  'Finance Director',
  'Customer Success Lead',
  'Procurement Head',
  'Founder',
  'Regional Manager',
  'Sales Manager',
  'Support Manager'
];

const OWNERS = ['Miki', 'Selam', 'Dawit', 'Ruth', 'Abel', 'Marta'];
const CITIES = ['Addis Ababa', 'Nairobi', 'Kigali', 'Lagos', 'Accra', 'Dar es Salaam'];

const NOTE_BANK = [
  'Interested in automation for customer onboarding and follow-up cadence.',
  'Needs support SLA guarantees before procurement can move forward.',
  'Prefers monthly billing with quarterly performance reviews.',
  'Comparing 2 competitors and requested implementation timeline.',
  'Warm intro from partner network, decision team already engaged.',
  'Expansion deal connected to support quality and account growth.'
];

const SUBJECT_BANK = [
  'Discovery follow-up',
  'Solution walkthrough',
  'Pricing clarification',
  'Support case update',
  'Executive alignment meeting',
  'Contract redline review'
];

@Injectable({ providedIn: 'root' })
export class PortfolioStoreService {
  private readonly state = signal<CrmState>({
    contacts: [],
    interactions: [],
    hydrated: false,
    storage: 'indexeddb'
  });

  private dbPromise?: Promise<IDBDatabase>;
  private readonly analyticsMemo = memoizeByRefs(
    (contacts: ContactRecord[], interactions: InteractionRecord[]) =>
      this.buildAnalytics(contacts, interactions)
  );
  private readonly interactionMapMemo = memoizeByRef((interactions: InteractionRecord[]) =>
    this.buildInteractionMap(interactions)
  );

  readonly contacts = computed(() => this.state().contacts);
  readonly interactions = computed(() => this.state().interactions);
  readonly contactCount = computed(() => this.state().contacts.length);
  readonly hydrated = computed(() => this.state().hydrated);
  readonly storageEngine = computed(() => this.state().storage);

  private readonly analytics = computed(() => this.analyticsMemo(this.contacts(), this.interactions()));
  readonly summary = computed(() => this.analytics().summary);
  readonly stagePipeline = computed(() => this.analytics().pipeline);
  readonly interactionMix = computed(() => this.analytics().interactionMix);
  readonly ownerPerformance = computed(() => this.analytics().ownerPerformance);
  readonly behaviorPatterns = computed(() => this.analytics().behaviorPatterns);
  readonly pipelineChart = computed(() => this.analytics().pipelineChart);
  readonly touchpointChart = computed(() => this.analytics().touchpointChart);

  private readonly interactionMap = computed(() => this.interactionMapMemo(this.interactions()));

  constructor() {
    void this.bootstrap();
  }

  addContact(input: CreateContactInput): void {
    const now = new Date().toISOString();
    const stage = input.stage;
    const contact: ContactRecord = {
      id: this.makeId('ct'),
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      company: input.company.trim(),
      title: input.title.trim(),
      owner: input.owner.trim(),
      city: input.city.trim(),
      country: input.country.trim(),
      social: {
        linkedin: input.social.linkedin.trim(),
        x: input.social.x.trim(),
        telegram: input.social.telegram.trim()
      },
      stage,
      stageOrder: this.nextStageOrder(stage),
      leadScore: clamp(Math.round(input.leadScore), 0, 100),
      estimatedDealValue: Math.max(0, Math.round(input.estimatedDealValue)),
      createdAt: now,
      updatedAt: now,
      lastInteractionAt: now,
      interactionCount: 0,
      notes: input.notes.trim()
    };

    const nextContacts = [contact, ...this.contacts()];
    this.state.update((state) => ({ ...state, contacts: nextContacts }));
    void this.persistContact(contact);
  }

  addInteraction(input: CreateInteractionInput): void {
    const contacts = this.contacts();
    const index = contacts.findIndex((contact) => contact.id === input.contactId);
    if (index < 0) {
      return;
    }

    const now = new Date().toISOString();
    const interaction: InteractionRecord = {
      id: this.makeId('it'),
      contactId: input.contactId,
      type: input.type,
      direction: input.direction,
      outcome: input.outcome,
      subject: input.subject.trim(),
      summary: input.summary.trim(),
      openedTicketId: input.openedTicketId?.trim() || null,
      happenedAt: now,
      actor: input.actor.trim()
    };

    const scoreShift =
      interaction.outcome === 'positive' ? 4 : interaction.outcome === 'negative' ? -5 : 1;
    const existing = contacts[index];
    const updated: ContactRecord = {
      ...existing,
      updatedAt: now,
      lastInteractionAt: now,
      interactionCount: existing.interactionCount + 1,
      leadScore: clamp(existing.leadScore + scoreShift, 0, 100)
    };

    const nextContacts = [...contacts];
    nextContacts[index] = updated;

    const nextInteractions = [interaction, ...this.interactions()];
    this.state.update((state) => ({
      ...state,
      contacts: nextContacts,
      interactions: nextInteractions
    }));

    void this.persistContact(updated);
    void this.persistInteraction(interaction);
  }

  advanceStage(contactId: string): void {
    this.updateStageByFlow(contactId, 1);
  }

  regressStage(contactId: string): void {
    this.updateStageByFlow(contactId, -1);
  }

  markClosedWon(contactId: string): void {
    this.setStage(contactId, 'closed-won');
  }

  markClosedLost(contactId: string): void {
    this.setStage(contactId, 'closed-lost');
  }

  setStage(contactId: string, stage: LeadStage): void {
    const targetOrder = this.nextStageOrder(stage);
    this.moveContactsBulk([{ id: contactId, stage, stageOrder: targetOrder }]);
  }

  moveContact(contactId: string, stage: LeadStage, stageOrder: number): void {
    this.moveContactsBulk([{ id: contactId, stage, stageOrder }]);
  }

  moveContactsBulk(moves: ContactStageMove[]): void {
    if (moves.length === 0) {
      return;
    }

    const latestById = new Map<string, ContactStageMove>();
    for (const move of moves) {
      latestById.set(move.id, move);
    }

    const now = new Date().toISOString();
    const updatedContacts: ContactRecord[] = [];
    let changed = false;

    const nextContacts = this.contacts().map((contact) => {
      const move = latestById.get(contact.id);
      if (!move) {
        return contact;
      }

      changed = true;
      const updated: ContactRecord = {
        ...contact,
        stage: move.stage,
        stageOrder: move.stageOrder,
        updatedAt: now
      };
      updatedContacts.push(updated);
      return updated;
    });

    if (!changed) {
      return;
    }

    this.state.update((state) => ({ ...state, contacts: nextContacts }));
    void this.persistContactsBatch(updatedContacts);
  }

  resetDemoData(): void {
    const { contacts, interactions } = this.generateSeedData(TARGET_CONTACT_COUNT);
    this.state.update((state) => ({ ...state, contacts, interactions }));
    void this.persistReplaceAll(contacts, interactions);
  }

  interactionsForContact(contactId: string): InteractionRecord[] {
    return this.interactionMap().get(contactId) ?? [];
  }

  stageLabel(stage: LeadStage): string {
    return STAGE_LABELS[stage];
  }

  private async bootstrap(): Promise<void> {
    if (typeof indexedDB === 'undefined') {
      const fallback = this.generateSeedData(8_000);
      this.state.set({ ...fallback, hydrated: true, storage: 'memory' });
      return;
    }

    try {
      const db = await this.openDb();
      const existingContacts = await this.readAllContacts(db);
      const existingInteractions = await this.readAllInteractions(db);

      const seedNeeded = existingContacts.length < TARGET_CONTACT_COUNT;
      if (seedNeeded) {
        const seeded = this.generateSeedData(TARGET_CONTACT_COUNT);
        await this.replaceAllData(db, seeded.contacts, seeded.interactions);
        this.state.set({
          contacts: seeded.contacts,
          interactions: seeded.interactions,
          hydrated: true,
          storage: 'indexeddb'
        });
        return;
      }

      const normalizedContacts = this.normalizeContactsForBoard(existingContacts);
      this.state.set({
        contacts: normalizedContacts,
        interactions: sortInteractions(existingInteractions),
        hydrated: true,
        storage: 'indexeddb'
      });
    } catch {
      const fallback = this.generateSeedData(10_000);
      this.state.set({ ...fallback, hydrated: true, storage: 'memory' });
    }
  }

  private updateStageByFlow(contactId: string, direction: 1 | -1): void {
    this.updateContact(contactId, (contact) => {
      const index = STAGE_FLOW.indexOf(contact.stage);
      const nextIndex = clamp(index + direction, 0, STAGE_FLOW.length - 1);
      const nextStage = STAGE_FLOW[nextIndex];
      return {
        ...contact,
        stage: nextStage,
        stageOrder:
          nextStage === contact.stage ? contact.stageOrder : this.nextStageOrder(nextStage),
        updatedAt: new Date().toISOString()
      };
    });
  }

  private updateContact(contactId: string, updater: (contact: ContactRecord) => ContactRecord): void {
    const contacts = this.contacts();
    const index = contacts.findIndex((contact) => contact.id === contactId);
    if (index < 0) {
      return;
    }

    const updated = updater(contacts[index]);
    const nextContacts = [...contacts];
    nextContacts[index] = updated;

    this.state.update((state) => ({ ...state, contacts: nextContacts }));
    void this.persistContact(updated);
  }

  private buildAnalytics(
    contacts: ContactRecord[],
    interactions: InteractionRecord[]
  ): CrmAnalytics {
    const stageMap = new Map<LeadStage, { count: number; amount: number }>(
      STAGE_FLOW.map((stage) => [stage, { count: 0, amount: 0 }])
    );
    const ownerMap = new Map<string, OwnerAggregate>();

    let totalLeads = 0;
    let wonDeals = 0;
    let lostDeals = 0;
    let openPipelineValue = 0;
    let highIntent = 0;
    let staleLeads = 0;
    let freshLeads = 0;

    const now = Date.now();

    for (const contact of contacts) {
      const stage = stageMap.get(contact.stage);
      if (stage) {
        stage.count += 1;
        stage.amount += contact.estimatedDealValue;
      }

      const owner =
        ownerMap.get(contact.owner) ??
        ({
          owner: contact.owner,
          openLeads: 0,
          wonDeals: 0,
          lostDeals: 0,
          pipelineValue: 0
        } satisfies OwnerAggregate);

      if (OPEN_STAGES.has(contact.stage)) {
        totalLeads += 1;
        owner.openLeads += 1;
        owner.pipelineValue += contact.estimatedDealValue;
        openPipelineValue += contact.estimatedDealValue;

        if (contact.leadScore >= 75) {
          highIntent += 1;
        }

        const ageDays = (now - new Date(contact.lastInteractionAt).getTime()) / (1000 * 60 * 60 * 24);
        if (ageDays >= 14) {
          staleLeads += 1;
        } else {
          freshLeads += 1;
        }
      } else if (contact.stage === 'closed-won') {
        wonDeals += 1;
        owner.wonDeals += 1;
      } else if (contact.stage === 'closed-lost') {
        lostDeals += 1;
        owner.lostDeals += 1;
      }

      ownerMap.set(contact.owner, owner);
    }

    const touchpointCounts: Record<InteractionRecord['type'], number> = {
      email: 0,
      call: 0,
      meeting: 0,
      'support-ticket': 0
    };

    let positiveMeetings = 0;
    let meetingsTotal = 0;

    for (const interaction of interactions) {
      touchpointCounts[interaction.type] += 1;
      if (interaction.type === 'meeting') {
        meetingsTotal += 1;
        if (interaction.outcome === 'positive') {
          positiveMeetings += 1;
        }
      }
    }

    const interactionTotal = interactions.length;

    const pipelineBase = stageMap.get('initial-contact')?.count ?? 0;
    const pipeline: StagePipelinePoint[] = STAGE_FLOW.map((stage) => {
      const aggregate = stageMap.get(stage) ?? { count: 0, amount: 0 };
      return {
        stage,
        label: STAGE_LABELS[stage],
        count: aggregate.count,
        amount: aggregate.amount,
        conversionFromStart:
          pipelineBase > 0 ? (aggregate.count / pipelineBase) * 100 : 0
      };
    });

    const interactionMix: InteractionMixPoint[] = (Object.keys(touchpointCounts) as Array<
      InteractionRecord['type']
    >)
      .map((type) => {
        const count = touchpointCounts[type];
        return {
          type,
          label: TOUCHPOINT_LABELS[type],
          count,
          percent: interactionTotal > 0 ? (count / interactionTotal) * 100 : 0
        };
      })
      .sort((a, b) => b.count - a.count);

    const ownerPerformance: OwnerPerformancePoint[] = [...ownerMap.values()]
      .map((owner) => {
        const decisions = owner.wonDeals + owner.lostDeals;
        return {
          owner: owner.owner,
          openLeads: owner.openLeads,
          wonDeals: owner.wonDeals,
          conversionRate: decisions > 0 ? owner.wonDeals / decisions : 0,
          pipelineValue: owner.pipelineValue
        };
      })
      .sort((a, b) => b.pipelineValue - a.pipelineValue);

    const decisions = wonDeals + lostDeals;
    const summary: DashboardSummary = {
      totalContacts: contacts.length,
      totalLeads,
      wonDeals,
      lostDeals,
      openPipelineValue,
      avgInteractionsPerContact: contacts.length > 0 ? interactionTotal / contacts.length : 0,
      conversionRate: decisions > 0 ? wonDeals / decisions : 0
    };

    const behaviorPatterns: BehaviorPatternPoint[] = [
      {
        label: 'High-intent leads',
        value: totalLeads > 0 ? (highIntent / totalLeads) * 100 : 0,
        hint: `${highIntent.toLocaleString()} leads scored 75+`
      },
      {
        label: 'Fresh engagement',
        value: totalLeads > 0 ? (freshLeads / totalLeads) * 100 : 0,
        hint: `${freshLeads.toLocaleString()} leads touched in last 14 days`
      },
      {
        label: 'Stale opportunities',
        value: totalLeads > 0 ? (staleLeads / totalLeads) * 100 : 0,
        hint: `${staleLeads.toLocaleString()} leads without recent touchpoint`
      },
      {
        label: 'Meeting win signal',
        value: meetingsTotal > 0 ? (positiveMeetings / meetingsTotal) * 100 : 0,
        hint: `${positiveMeetings.toLocaleString()} positive meetings`
      }
    ];

    const pipelineChart: ReportChartPoint[] = pipeline.map((point) => ({
      label: point.label,
      value: point.conversionFromStart,
      target: point.stage === 'closed-won' ? 35 : undefined,
      meta: `${point.count.toLocaleString()} leads`
    }));

    const touchpointChart: ReportChartPoint[] = interactionMix.map((point) => ({
      label: point.label,
      value: point.percent,
      target: point.type === 'meeting' ? 28 : undefined,
      meta: `${point.count.toLocaleString()} interactions`
    }));

    return {
      summary,
      pipeline,
      interactionMix,
      ownerPerformance,
      behaviorPatterns,
      pipelineChart,
      touchpointChart
    };
  }

  private buildInteractionMap(
    interactions: InteractionRecord[]
  ): Map<string, InteractionRecord[]> {
    const map = new Map<string, InteractionRecord[]>();
    for (const interaction of interactions) {
      const bucket = map.get(interaction.contactId);
      if (bucket) {
        bucket.push(interaction);
      } else {
        map.set(interaction.contactId, [interaction]);
      }
    }
    return map;
  }

  private generateSeedData(count: number): {
    contacts: ContactRecord[];
    interactions: InteractionRecord[];
  } {
    const contacts: ContactRecord[] = [];
    const interactions: InteractionRecord[] = [];
    const now = Date.now();
    const nextStageOrder: Record<LeadStage, number> = {
      'initial-contact': 0,
      qualified: 0,
      proposal: 0,
      negotiation: 0,
      'closed-won': 0,
      'closed-lost': 0
    };

    for (let i = 0; i < count; i += 1) {
      const first = FIRST_NAMES[i % FIRST_NAMES.length];
      const last = LAST_NAMES[(i * 7) % LAST_NAMES.length];
      const fullName = `${first} ${last}`;
      const company = COMPANIES[i % COMPANIES.length];
      const owner = OWNERS[i % OWNERS.length];
      const title = TITLES[(i * 3) % TITLES.length];
      const city = CITIES[(i * 5) % CITIES.length];
      const leadScore = 38 + ((i * 13) % 61);
      const stage = this.seedStage(i);
      const stageOrder = nextStageOrder[stage];
      nextStageOrder[stage] += STAGE_ORDER_STEP;
      const dealValue = 8_500 + ((i * 197) % 140_000);
      const createdAt = new Date(now - ((i * 17) % 240) * 86_400_000).toISOString();
      const lastInteractionAt = new Date(now - ((i * 11) % 41) * 86_400_000).toISOString();

      const contact: ContactRecord = {
        id: `ct-seed-${i + 1}`,
        fullName,
        email: `${first.toLowerCase()}.${last.toLowerCase()}${i % 91}@example-crm.com`,
        phone: `+251-9${String(10000000 + (i % 89999999)).slice(0, 8)}`,
        company,
        title,
        owner,
        city,
        country: 'Ethiopia',
        social: {
          linkedin: `linkedin.com/in/${first.toLowerCase()}-${last.toLowerCase()}-${i % 499}`,
          x: `@${first.toLowerCase()}${(i * 9) % 999}`,
          telegram: `@${last.toLowerCase()}_${(i * 11) % 777}`
        },
        stage,
        stageOrder,
        leadScore,
        estimatedDealValue: dealValue,
        createdAt,
        updatedAt: lastInteractionAt,
        lastInteractionAt,
        interactionCount: 0,
        notes: NOTE_BANK[i % NOTE_BANK.length]
      };

      const interactionCount = i % 3 === 0 ? 2 : i % 2 === 0 ? 1 : 0;
      let latestInteraction = contact.lastInteractionAt;

      for (let j = 0; j < interactionCount; j += 1) {
        const happenedAt = new Date(now - (((i * 7 + j * 5) % 65) + 1) * 86_400_000).toISOString();
        if (happenedAt > latestInteraction) {
          latestInteraction = happenedAt;
        }

        const type = this.seedInteractionType(i, j);
        const outcome = this.seedOutcome(i, j);
        interactions.push({
          id: `it-seed-${i + 1}-${j + 1}`,
          contactId: contact.id,
          type,
          direction: (i + j) % 2 === 0 ? 'outbound' : 'inbound',
          outcome,
          subject: SUBJECT_BANK[(i + j) % SUBJECT_BANK.length],
          summary: `${TOUCHPOINT_LABELS[type]} touchpoint captured for pipeline progression.`,
          openedTicketId: type === 'support-ticket' ? `TCK-${10_000 + ((i + j) % 50_000)}` : null,
          happenedAt,
          actor: owner
        });
      }

      contact.lastInteractionAt = latestInteraction;
      contact.updatedAt = latestInteraction;
      contact.interactionCount = interactionCount;
      contacts.push(contact);
    }

    return {
      contacts,
      interactions: sortInteractions(interactions)
    };
  }

  private seedStage(i: number): LeadStage {
    const mod = i % 100;
    if (mod < 36) {
      return 'initial-contact';
    }
    if (mod < 62) {
      return 'qualified';
    }
    if (mod < 80) {
      return 'proposal';
    }
    if (mod < 92) {
      return 'negotiation';
    }
    if (mod < 97) {
      return 'closed-won';
    }
    return 'closed-lost';
  }

  private seedInteractionType(i: number, j: number): InteractionRecord['type'] {
    const value = (i + j) % 12;
    if (value < 5) {
      return 'email';
    }
    if (value < 8) {
      return 'call';
    }
    if (value < 10) {
      return 'meeting';
    }
    return 'support-ticket';
  }

  private seedOutcome(i: number, j: number): InteractionRecord['outcome'] {
    const value = (i * 3 + j * 5) % 10;
    if (value < 5) {
      return 'positive';
    }
    if (value < 8) {
      return 'neutral';
    }
    return 'negative';
  }

  private nextStageOrder(stage: LeadStage): number {
    let maxOrder = -STAGE_ORDER_STEP;
    for (const contact of this.contacts()) {
      if (contact.stage === stage && Number.isFinite(contact.stageOrder) && contact.stageOrder > maxOrder) {
        maxOrder = contact.stageOrder;
      }
    }

    return maxOrder + STAGE_ORDER_STEP;
  }

  private normalizeContactsForBoard(contacts: ContactRecord[]): ContactRecord[] {
    const nextOrderByStage: Record<LeadStage, number> = {
      'initial-contact': 0,
      qualified: 0,
      proposal: 0,
      negotiation: 0,
      'closed-won': 0,
      'closed-lost': 0
    };

    for (const contact of contacts) {
      if (!Number.isFinite(contact.stageOrder)) {
        continue;
      }

      nextOrderByStage[contact.stage] = Math.max(
        nextOrderByStage[contact.stage],
        contact.stageOrder + STAGE_ORDER_STEP
      );
    }

    let changed = false;
    const normalized = contacts.map((contact) => {
      if (Number.isFinite(contact.stageOrder)) {
        return contact;
      }

      const stageOrder = nextOrderByStage[contact.stage];
      nextOrderByStage[contact.stage] += STAGE_ORDER_STEP;
      changed = true;
      return {
        ...contact,
        stageOrder
      };
    });

    return changed ? normalized : contacts;
  }

  private async openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(STORAGE_DB, STORAGE_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(CONTACT_STORE)) {
          db.createObjectStore(CONTACT_STORE, { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains(INTERACTION_STORE)) {
          const store = db.createObjectStore(INTERACTION_STORE, { keyPath: 'id' });
          store.createIndex('by-contact', 'contactId', { unique: false });
          store.createIndex('by-date', 'happenedAt', { unique: false });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });

    return this.dbPromise;
  }

  private async readAllContacts(db: IDBDatabase): Promise<ContactRecord[]> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CONTACT_STORE, 'readonly');
      const store = tx.objectStore(CONTACT_STORE);
      const request = store.getAll();
      request.onsuccess = () => resolve((request.result as ContactRecord[]) ?? []);
      request.onerror = () => reject(request.error ?? new Error('Failed to read contacts'));
    });
  }

  private async readAllInteractions(db: IDBDatabase): Promise<InteractionRecord[]> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(INTERACTION_STORE, 'readonly');
      const store = tx.objectStore(INTERACTION_STORE);
      const request = store.getAll();
      request.onsuccess = () => resolve((request.result as InteractionRecord[]) ?? []);
      request.onerror = () => reject(request.error ?? new Error('Failed to read interactions'));
    });
  }

  private async persistReplaceAll(
    contacts: ContactRecord[],
    interactions: InteractionRecord[]
  ): Promise<void> {
    if (this.storageEngine() !== 'indexeddb') {
      return;
    }
    const db = await this.openDb();
    await this.replaceAllData(db, contacts, interactions);
  }

  private async replaceAllData(
    db: IDBDatabase,
    contacts: ContactRecord[],
    interactions: InteractionRecord[]
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([CONTACT_STORE, INTERACTION_STORE], 'readwrite');
      const contactStore = tx.objectStore(CONTACT_STORE);
      const interactionStore = tx.objectStore(INTERACTION_STORE);

      contactStore.clear();
      interactionStore.clear();

      for (const contact of contacts) {
        contactStore.put(contact);
      }

      for (const interaction of interactions) {
        interactionStore.put(interaction);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to replace CRM data'));
      tx.onabort = () => reject(tx.error ?? new Error('CRM replace transaction aborted'));
    });
  }

  private async persistContact(contact: ContactRecord): Promise<void> {
    if (this.storageEngine() !== 'indexeddb') {
      return;
    }

    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CONTACT_STORE, 'readwrite');
      tx.objectStore(CONTACT_STORE).put(contact);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to persist contact'));
      tx.onabort = () => reject(tx.error ?? new Error('Persist contact transaction aborted'));
    });
  }

  private async persistContactsBatch(contacts: ContactRecord[]): Promise<void> {
    if (this.storageEngine() !== 'indexeddb' || contacts.length === 0) {
      return;
    }

    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CONTACT_STORE, 'readwrite');
      const store = tx.objectStore(CONTACT_STORE);
      for (const contact of contacts) {
        store.put(contact);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to persist contact batch'));
      tx.onabort = () => reject(tx.error ?? new Error('Persist contact batch transaction aborted'));
    });
  }

  private async persistInteraction(interaction: InteractionRecord): Promise<void> {
    if (this.storageEngine() !== 'indexeddb') {
      return;
    }

    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(INTERACTION_STORE, 'readwrite');
      tx.objectStore(INTERACTION_STORE).put(interaction);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to persist interaction'));
      tx.onabort = () => reject(tx.error ?? new Error('Persist interaction transaction aborted'));
    });
  }

  private makeId(prefix: string): string {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return `${prefix}_${crypto.randomUUID()}`;
    }

    return `${prefix}_${Math.random().toString(36).slice(2, 11)}`;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sortInteractions(interactions: InteractionRecord[]): InteractionRecord[] {
  return [...interactions].sort((a, b) =>
    a.happenedAt === b.happenedAt ? 0 : a.happenedAt > b.happenedAt ? -1 : 1
  );
}

function memoizeByRef<TArg extends object, TResult>(
  fn: (arg: TArg) => TResult
): (arg: TArg) => TResult {
  let cachedArg: TArg | undefined;
  let cachedResult: TResult | undefined;

  return (arg: TArg): TResult => {
    if (cachedArg === arg && cachedResult !== undefined) {
      return cachedResult;
    }

    cachedArg = arg;
    cachedResult = fn(arg);
    return cachedResult;
  };
}

function memoizeByRefs<TArgA extends object, TArgB extends object, TResult>(
  fn: (argA: TArgA, argB: TArgB) => TResult
): (argA: TArgA, argB: TArgB) => TResult {
  let cachedArgA: TArgA | undefined;
  let cachedArgB: TArgB | undefined;
  let cachedResult: TResult | undefined;

  return (argA: TArgA, argB: TArgB): TResult => {
    if (cachedArgA === argA && cachedArgB === argB && cachedResult !== undefined) {
      return cachedResult;
    }

    cachedArgA = argA;
    cachedArgB = argB;
    cachedResult = fn(argA, argB);
    return cachedResult;
  };
}
