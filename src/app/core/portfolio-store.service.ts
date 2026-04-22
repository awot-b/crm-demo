import { Injectable, computed, signal } from '@angular/core';
import {
  BorrowerClient,
  BranchExposure,
  ClientStatus,
  CreateClientInput,
  DashboardSummary,
  RepaymentReportPoint,
  RiskQueueItem
} from './models';

interface GeoPoint {
  latitude: number;
  longitude: number;
}

interface PortfolioState {
  clients: BorrowerClient[];
  hydrated: boolean;
  storage: 'indexeddb' | 'memory';
}

interface PortfolioAnalytics {
  summary: DashboardSummary;
  riskQueue: RiskQueueItem[];
  repaymentReport: RepaymentReportPoint[];
}

const TARGET_BORROWER_COUNT = 100_000;
const STORAGE_DB = 'microfinance-demo-db';
const STORAGE_DB_VERSION = 1;
const CLIENT_STORE = 'clients';

const BRANCH_HUBS: Record<string, GeoPoint> = {
  'Addis Central': { latitude: 8.9806, longitude: 38.7578 },
  'Bole East': { latitude: 8.9972, longitude: 38.7871 },
  'Akaki South': { latitude: 8.8825, longitude: 38.8005 }
};

const BRANCHES = Object.keys(BRANCH_HUBS);
const OFFICERS = ['Officer Miki', 'Officer Selam', 'Officer Dawit', 'Officer Ruth', 'Officer Abel'];
const SEGMENTS: BorrowerClient['segment'][] = ['individual', 'group', 'sme'];
const BUSINESS_TYPES = [
  'Coffee Retail',
  'Produce Trading',
  'Tailoring',
  'Dairy Supply',
  'Street Food',
  'Repair Workshop',
  'Poultry',
  'Phone Accessories',
  'Grain Milling',
  'Small Pharmacy'
];
const VILLAGES = [
  'Kirkos',
  'Lideta',
  'Gerji',
  'Bole Bulbula',
  'Kality',
  'Akaki',
  'Mexico',
  'Summit',
  'Sar Bet',
  'Gofa'
];

const RECOMMENDATIONS = [
  'Schedule same-day visit with flexible repayment plan.',
  'Escalate to group guarantor and trigger reminder sequence.',
  'Offer short grace extension tied to weekly check-ins.',
  'Prioritize field collection visit within 48 hours.'
];

@Injectable({ providedIn: 'root' })
export class PortfolioStoreService {
  private readonly state = signal<PortfolioState>({
    clients: [],
    hydrated: false,
    storage: 'indexeddb'
  });

  private dbPromise?: Promise<IDBDatabase>;
  private readonly analyticsMemo = memoizeByRef((clients: BorrowerClient[]) =>
    this.buildAnalytics(clients)
  );

  readonly clients = computed(() => this.state().clients);
  readonly clientCount = computed(() => this.state().clients.length);
  readonly hydrated = computed(() => this.state().hydrated);
  readonly storageEngine = computed(() => this.state().storage);

  private readonly analytics = computed(() => this.analyticsMemo(this.clients()));
  readonly summary = computed(() => this.analytics().summary);
  readonly riskQueue = computed(() => this.analytics().riskQueue);
  readonly repaymentReport = computed(() => this.analytics().repaymentReport);

  constructor() {
    void this.bootstrap();
  }

  addClient(input: CreateClientInput): void {
    const client: BorrowerClient = {
      id: this.makeId(),
      fullName: input.fullName.trim(),
      phone: input.phone.trim(),
      village: input.village.trim(),
      branch: input.branch.trim(),
      assignedOfficer: input.assignedOfficer.trim(),
      segment: input.segment,
      businessType: input.businessType.trim(),
      loanAmount: Number(input.loanAmount),
      outstanding: Number(input.loanAmount),
      dueDate: this.toIsoDate(input.dueInDays),
      daysPastDue: 0,
      repaymentRate: 1,
      lastContact: new Date().toISOString(),
      latitude: Number(input.latitude),
      longitude: Number(input.longitude),
      status: 'active'
    };

    const nextClients = [client, ...this.clients()];
    this.commit(nextClients);
    void this.persistPut(client);
  }

  touchClient(clientId: string): void {
    this.updateOne(clientId, (client) => ({
      ...client,
      lastContact: new Date().toISOString()
    }));
  }

  recordPayment(clientId: string, amount: number): void {
    this.updateOne(clientId, (client) => {
      const safeAmount = Math.max(0, amount);
      const outstanding = Math.max(0, client.outstanding - safeAmount);
      const repaid = client.loanAmount - outstanding;
      const repaymentRate = client.loanAmount > 0 ? repaid / client.loanAmount : 1;
      const daysPastDue = Math.max(0, client.daysPastDue - 5);
      const next = {
        ...client,
        outstanding,
        repaymentRate,
        daysPastDue,
        lastContact: new Date().toISOString()
      };
      return { ...next, status: this.deriveStatus(next) };
    });
  }

  escalateRisk(clientId: string): void {
    this.updateOne(clientId, (client) => {
      const next = {
        ...client,
        daysPastDue: client.daysPastDue + 7,
        lastContact: new Date().toISOString()
      };
      return { ...next, status: this.deriveStatus(next) };
    });
  }

  resetDemoData(): void {
    const nextClients = this.generateBorrowers(TARGET_BORROWER_COUNT);
    this.commit(nextClients);
    void this.persistReplaceAll(nextClients);
  }

  private async bootstrap(): Promise<void> {
    if (typeof indexedDB === 'undefined') {
      const fallback = this.generateBorrowers(3_000);
      this.state.set({ clients: fallback, hydrated: true, storage: 'memory' });
      return;
    }

    try {
      const db = await this.openDb();
      const existing = await this.readAllClients(db);
      const clients =
        existing.length >= TARGET_BORROWER_COUNT
          ? existing
          : await this.seedAndStore(db, TARGET_BORROWER_COUNT);

      this.state.set({
        clients: clients.map((client) => ({ ...client, status: this.deriveStatus(client) })),
        hydrated: true,
        storage: 'indexeddb'
      });
    } catch {
      const fallback = this.generateBorrowers(8_000);
      this.state.set({ clients: fallback, hydrated: true, storage: 'memory' });
    }
  }

  private updateOne(clientId: string, updater: (client: BorrowerClient) => BorrowerClient): void {
    const clients = this.clients();
    const index = clients.findIndex((client) => client.id === clientId);
    if (index < 0) {
      return;
    }

    const updatedClient = updater(clients[index]);
    const nextClients = [...clients];
    nextClients[index] = updatedClient;
    this.commit(nextClients);
    void this.persistPut(updatedClient);
  }

  private commit(nextClients: BorrowerClient[]): void {
    this.state.update((state) => ({ ...state, clients: nextClients }));
  }

  private buildAnalytics(clients: BorrowerClient[]): PortfolioAnalytics {
    let totalOutstanding = 0;
    let totalDisbursed = 0;
    let weightedRepayment = 0;
    let par30Amount = 0;
    let activeBorrowers = 0;

    const branchExposureMap = new Map<string, BranchExposure>();
    const reportMap = new Map<
      string,
      { weightedRepayment: number; disbursed: number; outstanding: number; clients: number }
    >();

    const riskCandidates: RiskQueueItem[] = [];

    for (const client of clients) {
      totalOutstanding += client.outstanding;
      totalDisbursed += client.loanAmount;
      weightedRepayment += client.loanAmount * client.repaymentRate;
      if (client.daysPastDue >= 30) {
        par30Amount += client.outstanding;
      }
      if (client.status !== 'closed') {
        activeBorrowers += 1;
      }

      const branchExposure = branchExposureMap.get(client.branch) ?? {
        branch: client.branch,
        outstanding: 0,
        clients: 0,
        atRiskClients: 0
      };
      branchExposure.outstanding += client.outstanding;
      branchExposure.clients += 1;
      if (client.status === 'at-risk' || client.status === 'late') {
        branchExposure.atRiskClients += 1;
      }
      branchExposureMap.set(client.branch, branchExposure);

      const reportEntry = reportMap.get(client.branch) ?? {
        weightedRepayment: 0,
        disbursed: 0,
        outstanding: 0,
        clients: 0
      };
      reportEntry.weightedRepayment += client.repaymentRate * client.loanAmount;
      reportEntry.disbursed += client.loanAmount;
      reportEntry.outstanding += client.outstanding;
      reportEntry.clients += 1;
      reportMap.set(client.branch, reportEntry);

      if (client.status !== 'closed') {
        const riskScore = this.calculateRiskScore(client);
        this.insertTopRisk(
          riskCandidates,
          {
            id: client.id,
            fullName: client.fullName,
            branch: client.branch,
            outstanding: client.outstanding,
            riskScore,
            recommendation: RECOMMENDATIONS[Math.floor(riskScore) % RECOMMENDATIONS.length]
          },
          6
        );

      }
    }

    const branchExposure = [...branchExposureMap.values()].sort((a, b) => b.outstanding - a.outstanding);

    const repaymentReport: RepaymentReportPoint[] = [...reportMap.entries()]
      .map(([label, aggregate]) => ({
        label,
        repaymentPct:
          aggregate.disbursed > 0 ? (aggregate.weightedRepayment / aggregate.disbursed) * 100 : 0,
        targetPct: 90,
        outstanding: aggregate.outstanding,
        clients: aggregate.clients
      }))
      .sort((a, b) => b.outstanding - a.outstanding);

    const summary: DashboardSummary = {
      totalDisbursed,
      totalOutstanding,
      repaymentRate: totalDisbursed > 0 ? weightedRepayment / totalDisbursed : 0,
      par30: totalOutstanding > 0 ? par30Amount / totalOutstanding : 0,
      activeBorrowers,
      branchExposure
    };

    return {
      summary,
      riskQueue: riskCandidates,
      repaymentReport
    };
  }

  private calculateRiskScore(client: BorrowerClient): number {
    const overdueComponent = client.daysPastDue * 1.8;
    const repaymentComponent = (1 - client.repaymentRate) * 60;
    const exposureComponent = client.outstanding / 4500;
    return overdueComponent + repaymentComponent + exposureComponent;
  }

  private insertTopRisk(target: RiskQueueItem[], item: RiskQueueItem, limit: number): void {
    if (target.length < limit) {
      target.push(item);
      target.sort((a, b) => b.riskScore - a.riskScore);
      return;
    }

    const last = target[target.length - 1];
    if (last && item.riskScore > last.riskScore) {
      target[target.length - 1] = item;
      target.sort((a, b) => b.riskScore - a.riskScore);
    }
  }

  private deriveStatus(client: BorrowerClient): ClientStatus {
    if (client.outstanding <= 0) {
      return 'closed';
    }
    if (client.daysPastDue >= 30 || client.repaymentRate < 0.65) {
      return 'late';
    }
    if (client.daysPastDue >= 10 || client.repaymentRate < 0.85) {
      return 'at-risk';
    }
    return 'active';
  }

  private toIsoDate(daysOffset: number): string {
    const date = new Date();
    date.setDate(date.getDate() + daysOffset);
    return date.toISOString();
  }

  private makeId(): string {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    return `c_${Math.random().toString(36).slice(2, 11)}`;
  }

  private generateBorrowers(count: number): BorrowerClient[] {
    const clients: BorrowerClient[] = [];

    for (let i = 0; i < count; i += 1) {
      const branch = BRANCHES[i % BRANCHES.length];
      const officer = OFFICERS[i % OFFICERS.length];
      const segment = SEGMENTS[i % SEGMENTS.length];
      const businessType = BUSINESS_TYPES[i % BUSINESS_TYPES.length];
      const village = VILLAGES[i % VILLAGES.length];
      const baseLoan = 35_000 + (i % 170) * 1_350;
      const repaymentRate = 0.52 + ((i * 37) % 45) / 100;
      const normalizedRepayment = Math.min(0.99, Math.max(0.5, repaymentRate));
      const outstanding = Math.max(0, Math.round(baseLoan * (1 - normalizedRepayment * 0.92)));
      const daysPastDue = (i * 19) % 47;
      const dueOffset = (i % 24) - 8;
      const branchHub = BRANCH_HUBS[branch];
      const latOffset = ((i % 17) - 8) * 0.0027;
      const lonOffset = (((i * 7) % 17) - 8) * 0.0025;

      const client: BorrowerClient = {
        id: `demo-${i + 1}`,
        fullName: `Borrower ${i + 1}`,
        phone: `09${String(10000000 + (i % 89999999)).slice(0, 8)}`,
        village,
        branch,
        assignedOfficer: officer,
        segment,
        businessType,
        loanAmount: baseLoan,
        outstanding,
        dueDate: this.toIsoDate(dueOffset),
        daysPastDue,
        repaymentRate: normalizedRepayment,
        lastContact: this.toIsoDate(-(i % 22)),
        latitude: branchHub.latitude + latOffset,
        longitude: branchHub.longitude + lonOffset,
        status: 'active'
      };

      clients.push({ ...client, status: this.deriveStatus(client) });
    }

    return clients;
  }

  private async openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(STORAGE_DB, STORAGE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CLIENT_STORE)) {
          db.createObjectStore(CLIENT_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });

    return this.dbPromise;
  }

  private async readAllClients(db: IDBDatabase): Promise<BorrowerClient[]> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CLIENT_STORE, 'readonly');
      const store = tx.objectStore(CLIENT_STORE);
      const request = store.getAll();
      request.onsuccess = () => resolve((request.result as BorrowerClient[]) ?? []);
      request.onerror = () => reject(request.error ?? new Error('Failed to read clients'));
    });
  }

  private async seedAndStore(db: IDBDatabase, count: number): Promise<BorrowerClient[]> {
    const clients = this.generateBorrowers(count);
    await this.replaceAllClients(db, clients);
    return clients;
  }

  private async persistReplaceAll(clients: BorrowerClient[]): Promise<void> {
    if (this.storageEngine() !== 'indexeddb') {
      return;
    }
    const db = await this.openDb();
    await this.replaceAllClients(db, clients);
  }

  private async replaceAllClients(db: IDBDatabase, clients: BorrowerClient[]): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CLIENT_STORE, 'readwrite');
      const store = tx.objectStore(CLIENT_STORE);
      store.clear();
      for (const client of clients) {
        store.put(client);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to replace clients'));
      tx.onabort = () => reject(tx.error ?? new Error('Replace clients aborted'));
    });
  }

  private async persistPut(client: BorrowerClient): Promise<void> {
    if (this.storageEngine() !== 'indexeddb') {
      return;
    }
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CLIENT_STORE, 'readwrite');
      tx.objectStore(CLIENT_STORE).put(client);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to persist client'));
      tx.onabort = () => reject(tx.error ?? new Error('Persist client aborted'));
    });
  }
}

function memoizeByRef<TArg extends object, TResult>(fn: (arg: TArg) => TResult): (arg: TArg) => TResult {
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
