import { CommonModule, DatePipe } from '@angular/common';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ContactRecord, InteractionRecord, InteractionType } from '../core/models';
import { PortfolioStoreService } from '../core/portfolio-store.service';

type OwnerFilter = 'all' | string;
type TypeFilter = 'all' | InteractionType;

interface TimelineEntry {
  interaction: InteractionRecord;
  contact: ContactRecord | null;
}

@Component({
  selector: 'app-touchpoint-timeline-page',
  standalone: true,
  imports: [CommonModule, FormsModule, ScrollingModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './touchpoint-timeline-page.component.html',
  styleUrl: './touchpoint-timeline-page.component.css'
})
export class TouchpointTimelinePageComponent {
  private readonly store = inject(PortfolioStoreService);

  readonly contacts = this.store.contacts;
  readonly interactions = this.store.interactions;
  readonly hydrated = this.store.hydrated;

  readonly query = signal('');
  readonly ownerFilter = signal<OwnerFilter>('all');
  readonly typeFilter = signal<TypeFilter>('all');

  readonly viewportHeightPx = 760;
  readonly rowHeightPx = 128;

  private readonly contactMapMemo = memoizeContactMap();
  private readonly timelineFilterMemo = memoizeTimelineFilter();

  readonly ownerOptions = computed(() => {
    const owners = new Set<string>();
    for (const contact of this.contacts()) {
      owners.add(contact.owner);
    }
    return [...owners].sort((a, b) => a.localeCompare(b));
  });

  readonly timeline = computed(() =>
    this.timelineFilterMemo(
      this.interactions(),
      this.contactMapMemo(this.contacts()),
      this.query().trim().toLowerCase(),
      this.ownerFilter(),
      this.typeFilter()
    )
  );

  setOwnerFilter(value: OwnerFilter): void {
    this.ownerFilter.set(value);
  }

  setTypeFilter(value: TypeFilter): void {
    this.typeFilter.set(value);
  }

  trackByInteractionId(_index: number, entry: TimelineEntry): string {
    return entry.interaction.id;
  }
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

function memoizeTimelineFilter(): (
  interactions: InteractionRecord[],
  contactMap: Map<string, ContactRecord>,
  query: string,
  owner: OwnerFilter,
  type: TypeFilter
) => TimelineEntry[] {
  let cachedInteractions: InteractionRecord[] | undefined;
  let cachedMap: Map<string, ContactRecord> | undefined;
  let cachedQuery = '';
  let cachedOwner: OwnerFilter = 'all';
  let cachedType: TypeFilter = 'all';
  let cachedResult: TimelineEntry[] = [];

  return (
    interactions: InteractionRecord[],
    contactMap: Map<string, ContactRecord>,
    query: string,
    owner: OwnerFilter,
    type: TypeFilter
  ): TimelineEntry[] => {
    if (
      cachedInteractions === interactions &&
      cachedMap === contactMap &&
      cachedQuery === query &&
      cachedOwner === owner &&
      cachedType === type
    ) {
      return cachedResult;
    }

    cachedResult = [];

    for (const interaction of interactions) {
      const contact = contactMap.get(interaction.contactId) ?? null;
      const recordOwner = contact?.owner ?? interaction.actor;

      if (owner !== 'all' && recordOwner !== owner) {
        continue;
      }

      if (type !== 'all' && interaction.type !== type) {
        continue;
      }

      if (query) {
        const haystack = `${interaction.subject} ${interaction.summary} ${interaction.type} ${interaction.direction} ${interaction.outcome} ${interaction.actor} ${interaction.openedTicketId ?? ''} ${contact?.fullName ?? ''} ${contact?.company ?? ''} ${recordOwner}`.toLowerCase();
        if (!haystack.includes(query)) {
          continue;
        }
      }

      cachedResult.push({ interaction, contact });
    }

    cachedInteractions = interactions;
    cachedMap = contactMap;
    cachedQuery = query;
    cachedOwner = owner;
    cachedType = type;
    return cachedResult;
  };
}
