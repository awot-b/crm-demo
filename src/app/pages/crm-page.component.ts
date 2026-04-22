import { CommonModule, DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { FormsModule } from '@angular/forms';
import { BorrowerClient, ClientStatus, CreateClientInput } from '../core/models';
import { PortfolioStoreService } from '../core/portfolio-store.service';
import { BorrowerFormComponent } from '../shared/borrower-form.component';
import { ModalComponent } from '../shared/modal.component';

type ClientFilter = ClientStatus | 'all';

@Component({
  selector: 'app-crm-page',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe, ScrollingModule, ModalComponent, BorrowerFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './crm-page.component.html',
  styleUrl: './crm-page.component.css'
})
export class CrmPageComponent {
  private readonly store = inject(PortfolioStoreService);

  readonly clients = this.store.clients;
  readonly query = signal('');
  readonly filter = signal<ClientFilter>('all');
  readonly createModalOpen = signal(false);
  readonly selectedClientId = signal<string | null>(null);

  readonly hydrated = this.store.hydrated;
  readonly storageEngine = this.store.storageEngine;
  readonly clientCount = this.store.clientCount;

  readonly viewportHeightPx = 560;
  readonly rowHeightPx = 76;

  private readonly filterMemo = memoizeFilter();
  private readonly mapMemo = memoizeClientMap();

  readonly filteredClients = computed(() =>
    this.filterMemo(this.clients(), this.query().trim().toLowerCase(), this.filter())
  );

  readonly selectedClient = computed(() => {
    const selectedId = this.selectedClientId();
    if (!selectedId) {
      return null;
    }
    return this.mapMemo(this.clients()).get(selectedId) ?? null;
  });

  readonly statusCounts = computed(() => {
    const counts = {
      active: 0,
      atRisk: 0,
      late: 0,
      closed: 0
    };

    for (const client of this.clients()) {
      if (client.status === 'active') {
        counts.active += 1;
      } else if (client.status === 'at-risk') {
        counts.atRisk += 1;
      } else if (client.status === 'late') {
        counts.late += 1;
      } else {
        counts.closed += 1;
      }
    }

    return counts;
  });

  readonly selectedClientAction = computed(() => {
    const client = this.selectedClient();
    if (!client) {
      return '';
    }
    if (client.status === 'late') {
      return 'Escalate to collections and run urgent field follow-up.';
    }
    if (client.status === 'at-risk') {
      return 'Trigger advisory call and schedule payment reminder.';
    }
    return 'Maintain relationship with routine follow-up and cross-sell.';
  });

  constructor() {
    effect(() => {
      // const filtered = this.filteredClients();
      // const selectedId = this.selectedClientId();
      // const stillVisible = selectedId ? filtered.some((client) => client.id === selectedId) : false;

      // if (!stillVisible) {
      //   this.selectedClientId.set(filtered[0]?.id ?? null);
      // }
    });
  }

  setFilter(value: ClientFilter): void {
    this.filter.set(value);
  }

  openCreateModal(): void {
    this.createModalOpen.set(true);
  }

  closeCreateModal(): void {
    this.createModalOpen.set(false);
  }

  addClient(input: CreateClientInput): void {
    this.store.addClient(input);
    this.closeCreateModal();
  }

  selectClient(clientId: string): void {
    this.selectedClientId.set(clientId);
  }

  markContacted(client: BorrowerClient): void {
    this.store.touchClient(client.id);
  }

  addPayment(client: BorrowerClient): void {
    const quickPayment = Math.max(1500, Math.round(client.loanAmount * 0.05));
    this.store.recordPayment(client.id, quickPayment);
  }

  escalate(client: BorrowerClient): void {
    this.store.escalateRisk(client.id);
  }

  resetDemoData(): void {
    this.store.resetDemoData();
  }

  trackByClientId(_index: number, client: BorrowerClient): string {
    return client.id;
  }
}

function memoizeFilter(): (
  clients: BorrowerClient[],
  query: string,
  filter: ClientFilter
) => BorrowerClient[] {
  let cachedClients: BorrowerClient[] | undefined;
  let cachedQuery = '';
  let cachedFilter: ClientFilter = 'all';
  let cachedResult: BorrowerClient[] = [];

  return (clients: BorrowerClient[], query: string, filter: ClientFilter): BorrowerClient[] => {
    if (cachedClients === clients && cachedQuery === query && cachedFilter === filter) {
      return cachedResult;
    }

    cachedResult = clients.filter((client) => {
      const matchesFilter = filter === 'all' ? true : client.status === filter;
      if (!matchesFilter) {
        return false;
      }

      if (!query) {
        return true;
      }

      return `${client.fullName} ${client.businessType} ${client.branch} ${client.village}`
        .toLowerCase()
        .includes(query);
    });

    cachedClients = clients;
    cachedQuery = query;
    cachedFilter = filter;
    return cachedResult;
  };
}

function memoizeClientMap(): (clients: BorrowerClient[]) => Map<string, BorrowerClient> {
  let cachedClients: BorrowerClient[] | undefined;
  let cachedMap = new Map<string, BorrowerClient>();

  return (clients: BorrowerClient[]): Map<string, BorrowerClient> => {
    if (cachedClients === clients) {
      return cachedMap;
    }

    cachedClients = clients;
    cachedMap = new Map<string, BorrowerClient>(clients.map((client) => [client.id, client]));
    return cachedMap;
  };
}
