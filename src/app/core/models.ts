export type LeadStage =
  | 'initial-contact'
  | 'qualified'
  | 'proposal'
  | 'negotiation'
  | 'closed-won'
  | 'closed-lost';

export type InteractionType = 'email' | 'call' | 'meeting' | 'support-ticket';
export type InteractionDirection = 'outbound' | 'inbound';
export type InteractionOutcome = 'positive' | 'neutral' | 'negative';

export interface SocialHandles {
  linkedin: string;
  x: string;
  telegram: string;
}

export interface ContactRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  company: string;
  title: string;
  owner: string;
  city: string;
  country: string;
  social: SocialHandles;
  stage: LeadStage;
  stageOrder: number;
  leadScore: number;
  estimatedDealValue: number;
  createdAt: string;
  updatedAt: string;
  lastInteractionAt: string;
  interactionCount: number;
  notes: string;
}

export interface CreateContactInput {
  fullName: string;
  email: string;
  phone: string;
  company: string;
  title: string;
  owner: string;
  city: string;
  country: string;
  social: SocialHandles;
  stage: LeadStage;
  leadScore: number;
  estimatedDealValue: number;
  notes: string;
}

export interface InteractionRecord {
  id: string;
  contactId: string;
  type: InteractionType;
  direction: InteractionDirection;
  outcome: InteractionOutcome;
  subject: string;
  summary: string;
  openedTicketId: string | null;
  happenedAt: string;
  actor: string;
}

export interface CreateInteractionInput {
  contactId: string;
  type: InteractionType;
  direction: InteractionDirection;
  outcome: InteractionOutcome;
  subject: string;
  summary: string;
  openedTicketId?: string;
  actor: string;
}

export interface DashboardSummary {
  totalContacts: number;
  totalLeads: number;
  wonDeals: number;
  lostDeals: number;
  openPipelineValue: number;
  avgInteractionsPerContact: number;
  conversionRate: number;
}

export interface StagePipelinePoint {
  stage: LeadStage;
  label: string;
  count: number;
  amount: number;
  conversionFromStart: number;
}

export interface InteractionMixPoint {
  type: InteractionType;
  label: string;
  count: number;
  percent: number;
}

export interface OwnerPerformancePoint {
  owner: string;
  openLeads: number;
  wonDeals: number;
  conversionRate: number;
  pipelineValue: number;
}

export interface BehaviorPatternPoint {
  label: string;
  value: number;
  hint: string;
}

export interface ReportChartPoint {
  label: string;
  value: number;
  target?: number;
  meta: string;
}
