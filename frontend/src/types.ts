export type Role = 'admin' | 'tenant';

export interface TenantRef {
  id: string;
  _id?: string;
  name: string | null;
  email?: string | null;
}

export interface HostRef {
  id: string;
  _id?: string;
  name: string | null;
  status?: string | null;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  tenant: TenantRef | null;
  createdAt?: string;
}

export interface Host {
  id: string;
  _id: string;
  name: string;
  order: number;
  status: 'online' | 'powered_off';
  cpuCapacityCores: number;
  ramCapacityGB: number;
  vcpuCapacity: number;
  usedVcpu: number;
  freeVcpu: number;
  usedRamGB: number;
  freeRamGB: number;
  cpuUtilizationPercent: number;
  ramUtilizationPercent: number;
  runningVms: number;
  stoppedVms: number;
  createdAt?: string;
  updatedAt?: string;
}

export type VmStatus = 'running' | 'stopped' | 'terminated';

export interface VM {
  id: string;
  _id: string;
  name: string;
  tenant: TenantRef | null;
  host: HostRef | null;
  vcpu: number;
  ramGB: number;
  osImage: string;
  osImageName: string;
  status: VmStatus;
  autoScalingGroup: string | null;
  createdAt: string;
  updatedAt: string;
  terminatedAt: string | null;
}

export interface VmListResponse {
  items: VM[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface EventLogItem {
  id: string;
  type: string;
  vm: { id: string; name: string | null } | null;
  tenant: { id: string; name: string } | null;
  actor: { id: string; name: string; email: string; role: Role } | null;
  sourceHost: { id: string; name: string | null } | null;
  destinationHost: { id: string; name: string | null } | null;
  message: string;
  metadata: Record<string, unknown>;
  timestamp: string;
  createdAt?: string;
}

export interface EventListResponse {
  items: EventLogItem[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface BillingRates {
  cpuRatePerVcpuHour: number;
  ramRatePerGBHour: number;
}

export interface BillingTotals {
  runningHours: number;
  cpuUsageHours: number;
  ramUsageHours: number;
  cpuCharges: number;
  ramCharges: number;
  totalAmount: number;
}

export interface BillVm extends BillingTotals {
  vmId: string;
  _id: string;
  name: string;
  status: VmStatus;
  vcpu: number;
  ramGB: number;
  currentMonthTotal: number;
  runningPeriods: Array<{ start: string; end: string }>;
}

export interface BillRecord {
  vmId: string;
  vmName: string;
  period: string;
  currency: string;
  vcpu: number;
  ramGB: number;
  runningPeriods: Array<{ start: string; end: string }>;
  runningHours: number;
  cpuUsageHours: number;
  ramUsageHours: number;
  cpuCharges: number;
  ramCharges: number;
  totalAmount: number;
}

export interface BillingHistoryEntry extends BillingTotals {
  period: string;
}

export interface TenantBill {
  tenant: { id: string; _id: string; name: string; email: string };
  generatedAt: string;
  currency: string;
  rates: BillingRates;
  period: string;
  currentMonth: BillingTotals & { period: string };
  allTime: BillingTotals;
  vms: BillVm[];
  history: BillingHistoryEntry[];
  records: BillRecord[];
}

export interface TenantConsumption {
  vms: { total: number; running: number; stopped: number; terminated: number };
  usedVcpu: number;
  usedRamGB: number;
  currentMonthCharges: number;
  allTimeCharges: number;
}

export interface Tenant {
  id: string;
  _id: string;
  name: string;
  email: string;
  createdAt: string;
  updatedAt?: string;
  consumption?: TenantConsumption;
}

export interface TenantDetail {
  tenant: Tenant;
  vms: VM[];
  consumption: TenantConsumption;
  billSummary: {
    period: string;
    currency: string;
    rates: BillingRates;
    currentMonth: BillingTotals;
    allTime: BillingTotals;
  };
}

export interface OsImage {
  id: string;
  name: string;
  family: string;
}

export interface AllocationPolicyOption {
  id: string;
  label: string;
  description: string;
}

export interface SettingsResponse {
  allocationPolicy: string;
  updatedAt?: string;
  availablePolicies: AllocationPolicyOption[];
  system: {
    physicalHosts: number;
    physicalCpuCoresPerHost: number;
    physicalRamGBPerHost: number;
    cpuOvercommitRatio: number;
    virtualCpuCapacityPerHost: number;
    ramOvercommitAllowed: boolean;
    defaultAllocationPolicy: string;
    alternativeAllocationPolicy: string;
    billing: { currency: string; cpuRatePerVcpuHour: number; ramRatePerGBHour: number };
    osImages: OsImage[];
    vmLimits: { minVcpu: number; maxVcpu: number; minRamGB: number; maxRamGB: number };
    energy: { wattsPerHost: number; hoursPerMonth: number; costPerKwhINR: number };
    autoscaling: {
      defaultThresholdPercent: number;
      defaultCooldownSeconds: number;
      defaultMaxVms: number;
      pollIntervalMs: number;
    };
  };
}

export interface Availability {
  totalHosts: number;
  onlineHosts: number;
  totalVcpuCapacity: number;
  usedVcpu: number;
  availableVcpu: number;
  totalRamGB: number;
  usedRamGB: number;
  availableRamGB: number;
  largestFreeVcpu: number;
  largestFreeRamGB: number;
  cpuUtilizationPercent: number;
  ramUtilizationPercent: number;
  physicalHosts: number;
  physicalCpuCoresPerHost: number;
  physicalRamGBPerHost: number;
  cpuOvercommitRatio: number;
  virtualCpuCapacityPerHost: number;
  ramOvercommitAllowed: boolean;
  allocationPolicy?: string;
}

export interface HostDetailResponse {
  host: Host;
  vms: VM[];
  utilizationHistory: Array<{
    timestamp: string;
    cpuUtilizationPercent: number;
    ramUtilizationPercent: number;
    usedVcpu: number;
    usedRamGB: number;
    runningVms: number;
  }>;
}

export interface HeatmapResponse {
  hours: number;
  from: string;
  to: string;
  hosts: Array<{
    id: string;
    name: string;
    status: 'online' | 'powered_off';
    cpuUtilizationPercent: number;
    ramUtilizationPercent: number;
    samples: Array<{
      timestamp: string;
      cpuUtilizationPercent: number;
      ramUtilizationPercent: number;
      usedVcpu: number;
      usedRamGB: number;
      runningVms: number;
    }>;
  }>;
}

export interface ConsolidationResult {
  policy: string;
  movedVms: Array<{ vmId: string; name: string; fromHost: string; toHost: string }>;
  poweredOffHosts: string[];
  skipped: Array<{ hostId: string; reason: string }>;
  estimatedEnergySavings: {
    hostsPoweredOff: number;
    wattsPerHost: number;
    hoursPerMonth: number;
    kwhPerMonth: number;
    costPerKwhInr?: number;
    costPerKwhINR?: number;
    inrPerMonth: number;
  };
}

export interface DashboardOverview {
  role: Role;
  policy: string;
  hostsSummary?: {
    total: number;
    online: number;
    poweredOff: number;
    totalVcpuCapacity: number;
    usedVcpu: number;
    availableVcpu: number;
    totalRamGB: number;
    usedRamGB: number;
    availableRamGB: number;
    cpuUtilizationPercent: number;
    ramUtilizationPercent: number;
  };
  hosts?: Host[];
  availability?: Availability;
  tenant?: { id: string; name: string; email: string };
  resources?: { usedVcpu: number; usedRamGB: number };
  vms: { total: number; running: number; stopped: number; terminated: number };
  revenue: {
    currency: string;
    period: string;
    monthlyEstimated: number;
    cpuCharges: number;
    ramCharges: number;
    tenantCount: number;
  };
  recentEvents: EventLogItem[];
}

export interface AutoScalingGroupItem {
  id: string;
  _id: string;
  name: string;
  tenant: TenantRef;
  template: { osImage: string; vcpu: number; ramGB: number; namePrefix: string };
  thresholdPercent: number;
  cooldownSeconds: number;
  maxVms: number;
  enabled: boolean;
  lastScaledAt: string | null;
  lastAttemptAt: string | null;
  activeVms: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutoScalingListResponse {
  items: AutoScalingGroupItem[];
  clusterCpuUtilizationPercent: number;
  thresholdMetric: string;
}

export interface AutoScalingEvaluationResult {
  groupId: string;
  name: string;
  scaled: boolean;
  reason: string;
  vm?: VM;
}

export interface AutoScalingEvaluateResponse {
  clusterCpuUtilizationPercent: number;
  evaluatedAt: string;
  results: AutoScalingEvaluationResult[];
}

export interface AssistantSuggestion {
  name: string;
  vcpu: number;
  ramGB: number;
  osImage: string;
  osImageName: string;
  quantity: number;
  rationale: string;
  parser: string;
  confidence: string;
}

export interface AssistantSuggestResponse {
  requiresConfirmation: boolean;
  confirmationMessage: string;
  suggestion: AssistantSuggestion;
  availability: {
    availableVcpu: number;
    availableRamGB: number;
    largestFreeVcpu: number;
    largestFreeRamGB: number;
    onlineHosts: number;
  };
}
