import { CommonModule, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ContactRecord, InteractionRecord, InteractionType, LeadStage } from '../core/models';
import { PortfolioStoreService } from '../core/portfolio-store.service';

type OwnerFilter = 'all' | string;
type TypeFilter = 'all' | InteractionType;
type WindowDays = 7 | 14 | 30;

interface TimelineEntry {
  interaction: InteractionRecord;
  contact: ContactRecord | null;
  stage: LeadStage;
}

interface TimelineDateColumn {
  key: string;
  label: string;
  weekday: string;
}

interface TimelineMatrixCell {
  dayKey: string;
  count: number;
  preview: TimelineEntry[];
  overflow: number;
  canLoadLess: boolean;
}

interface TimelineStageRow {
  stage: LeadStage;
  label: string;
  total: number;
  cells: TimelineMatrixCell[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const INITIAL_CELL_PREVIEW_COUNT = 2;
const LOAD_MORE_STEP = 10;
const STAGE_OPTIONS: Array<{ stage: LeadStage; label: string }> = [
  { stage: 'initial-contact', label: 'Initial Contact' },
  { stage: 'qualified', label: 'Qualified' },
  { stage: 'proposal', label: 'Proposal' },
  { stage: 'negotiation', label: 'Negotiation' },
  { stage: 'closed-won', label: 'Closed Won' },
  { stage: 'closed-lost', label: 'Closed Lost' }
];

@Component({
  selector: 'app-touchpoint-timeline-page',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe],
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
  readonly daysWindow = signal<WindowDays>(14);
  readonly windowOptions: WindowDays[] = [7, 14, 30];
  readonly expandedCellPreviewByKey = signal<Record<string, number>>({});

  private readonly contactMapMemo = memoizeContactMap();
  private readonly timelineFilterMemo = memoizeTimelineFilter();

  readonly ownerOptions = computed(() => {
    const owners = new Set<string>();
    for (const contact of this.contacts()) {
      owners.add(contact.owner);
    }
    return [...owners].sort((a, b) => a.localeCompare(b));
  });

  readonly timelineEntries = computed(() =>
    this.timelineFilterMemo(
      this.interactions(),
      this.contactMapMemo(this.contacts()),
      this.query().trim().toLowerCase(),
      this.ownerFilter(),
      this.typeFilter()
    )
  );

  readonly dateColumns = computed<TimelineDateColumn[]>(() => buildDateColumns(this.daysWindow()));

  readonly timelineMatrix = computed<TimelineStageRow[]>(() => {
    const columns = this.dateColumns();
    const daySet = new Set<string>(columns.map((column) => column.key));
    const expandedPreviewByCell = this.expandedCellPreviewByKey();

    const grouped: Record<LeadStage, Map<string, TimelineEntry[]>> = {
      'initial-contact': new Map<string, TimelineEntry[]>(),
      qualified: new Map<string, TimelineEntry[]>(),
      proposal: new Map<string, TimelineEntry[]>(),
      negotiation: new Map<string, TimelineEntry[]>(),
      'closed-won': new Map<string, TimelineEntry[]>(),
      'closed-lost': new Map<string, TimelineEntry[]>()
    };

    const totals: Record<LeadStage, number> = {
      'initial-contact': 0,
      qualified: 0,
      proposal: 0,
      negotiation: 0,
      'closed-won': 0,
      'closed-lost': 0
    };

    for (const entry of this.timelineEntries()) {
      const dayKey = toDayKey(entry.interaction.happenedAt);
      if (!dayKey || !daySet.has(dayKey)) {
        continue;
      }

      const stageMap = grouped[entry.stage];
      const bucket = stageMap.get(dayKey);
      if (bucket) {
        bucket.push(entry);
      } else {
        stageMap.set(dayKey, [entry]);
      }
      totals[entry.stage] += 1;
    }

    for (const stage of STAGE_OPTIONS) {
      for (const entries of grouped[stage.stage].values()) {
        entries.sort((a, b) =>
          a.interaction.happenedAt === b.interaction.happenedAt
            ? 0
            : a.interaction.happenedAt > b.interaction.happenedAt
              ? -1
              : 1
        );
      }
    }

    return STAGE_OPTIONS.map((stage) => {
      const stageMap = grouped[stage.stage];
      const cells: TimelineMatrixCell[] = columns.map((column) => {
        const entries = stageMap.get(column.key) ?? [];
        const cellKey = toTimelineCellKey(stage.stage, column.key);
        const previewCount = expandedPreviewByCell[cellKey] ?? INITIAL_CELL_PREVIEW_COUNT;
        const preview = entries.slice(0, previewCount);

        return {
          dayKey: column.key,
          count: entries.length,
          preview,
          overflow: Math.max(0, entries.length - preview.length),
          canLoadLess: preview.length > INITIAL_CELL_PREVIEW_COUNT
        };
      });

      return {
        stage: stage.stage,
        label: stage.label,
        total: totals[stage.stage],
        cells
      };
    });
  });

  readonly timelineCount = computed(() => this.timelineMatrix().reduce((sum, row) => sum + row.total, 0));

  setOwnerFilter(value: OwnerFilter): void {
    this.ownerFilter.set(value);
  }

  setTypeFilter(value: TypeFilter): void {
    this.typeFilter.set(value);
  }

  setDaysWindow(value: WindowDays | string): void {
    const parsed = Number(value);
    if (parsed === 7 || parsed === 14 || parsed === 30) {
      this.daysWindow.set(parsed);
    }
  }

  loadMoreInCell(stage: LeadStage, dayKey: string): void {
    const key = toTimelineCellKey(stage, dayKey);
    this.expandedCellPreviewByKey.update((state) => {
      const next = (state[key] ?? INITIAL_CELL_PREVIEW_COUNT) + LOAD_MORE_STEP;
      return {
        ...state,
        [key]: next
      };
    });
  }

  loadLessInCell(stage: LeadStage, dayKey: string): void {
    const key = toTimelineCellKey(stage, dayKey);
    this.expandedCellPreviewByKey.update((state) => {
      const current = state[key] ?? INITIAL_CELL_PREVIEW_COUNT;
      const next = Math.max(INITIAL_CELL_PREVIEW_COUNT, current - LOAD_MORE_STEP);

      if (next === current) {
        return state;
      }

      if (next === INITIAL_CELL_PREVIEW_COUNT) {
        const { [key]: _removed, ...rest } = state;
        return rest;
      }

      return {
        ...state,
        [key]: next
      };
    });
  }

  moreCountLabel(overflow: number): number {
    return Math.min(overflow, LOAD_MORE_STEP);
  }

  lessCountLabel(previewCount: number): number {
    return Math.min(LOAD_MORE_STEP, Math.max(0, previewCount - INITIAL_CELL_PREVIEW_COUNT));
  }

  trackByDateKey(_index: number, column: TimelineDateColumn): string {
    return column.key;
  }

  trackByStage(_index: number, row: TimelineStageRow): LeadStage {
    return row.stage;
  }

  trackByDayKey(_index: number, cell: TimelineMatrixCell): string {
    return cell.dayKey;
  }

  trackByInteractionId(_index: number, entry: TimelineEntry): string {
    return entry.interaction.id;
  }
}

function buildDateColumns(days: WindowDays): TimelineDateColumn[] {
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const columns: TimelineDateColumn[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(dayStart - offset * DAY_MS);
    columns.push({
      key: formatDayKey(date),
      label: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      weekday: date.toLocaleDateString(undefined, { weekday: 'short' })
    });
  }

  return columns;
}

function toDayKey(timestamp: string): string | null {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return formatDayKey(date);
}

function formatDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toTimelineCellKey(stage: LeadStage, dayKey: string): string {
  return `${stage}:${dayKey}`;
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
      const stage = contact?.stage ?? 'initial-contact';

      if (owner !== 'all' && recordOwner !== owner) {
        continue;
      }

      if (type !== 'all' && interaction.type !== type) {
        continue;
      }

      if (query) {
        const haystack =
          `${interaction.subject} ${interaction.summary} ${interaction.type} ${interaction.direction} ${interaction.outcome} ${interaction.actor} ${interaction.openedTicketId ?? ''} ${contact?.fullName ?? ''} ${contact?.company ?? ''} ${recordOwner} ${stage}`.toLowerCase();
        if (!haystack.includes(query)) {
          continue;
        }
      }

      cachedResult.push({ interaction, contact, stage });
    }

    cachedInteractions = interactions;
    cachedMap = contactMap;
    cachedQuery = query;
    cachedOwner = owner;
    cachedType = type;
    return cachedResult;
  };
}
