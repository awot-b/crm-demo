export type ClientStatus = 'active' | 'at-risk' | 'late' | 'closed';
export type ClientSegment = 'group' | 'individual' | 'sme';

export interface BorrowerClient {
  id: string;
  fullName: string;
  phone: string;
  village: string;
  branch: string;
  assignedOfficer: string;
  segment: ClientSegment;
  businessType: string;
  loanAmount: number;
  outstanding: number;
  dueDate: string;
  daysPastDue: number;
  repaymentRate: number;
  lastContact: string;
  latitude: number;
  longitude: number;
  status: ClientStatus;
}

export interface CreateClientInput {
  fullName: string;
  phone: string;
  village: string;
  branch: string;
  assignedOfficer: string;
  segment: ClientSegment;
  businessType: string;
  loanAmount: number;
  dueInDays: number;
  latitude: number;
  longitude: number;
}

export interface BranchExposure {
  branch: string;
  outstanding: number;
  clients: number;
  atRiskClients: number;
}

export interface RiskQueueItem {
  id: string;
  fullName: string;
  branch: string;
  outstanding: number;
  riskScore: number;
  recommendation: string;
}

export interface DashboardSummary {
  totalDisbursed: number;
  totalOutstanding: number;
  repaymentRate: number;
  par30: number;
  activeBorrowers: number;
  branchExposure: BranchExposure[];
}

export interface RepaymentReportPoint {
  label: string;
  repaymentPct: number;
  targetPct: number;
  outstanding: number;
  clients: number;
}
