export type EventTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral' | 'accent';

interface EventMeta {
  label: string;
  tone: EventTone;
}

const EVENT_META: Record<string, EventMeta> = {
  VM_CREATED: { label: 'VM created', tone: 'accent' },
  VM_STARTED: { label: 'VM started', tone: 'success' },
  VM_STOPPED: { label: 'VM stopped', tone: 'warning' },
  VM_TERMINATED: { label: 'VM terminated', tone: 'danger' },
  VM_MIGRATED: { label: 'VM migrated', tone: 'info' },
  ALLOCATION_REJECTED: { label: 'Allocation rejected', tone: 'danger' },
  AUTH_REGISTER: { label: 'Tenant registered', tone: 'accent' },
  AUTH_LOGIN: { label: 'Sign in', tone: 'neutral' },
  AUTH_LOGIN_FAILED: { label: 'Failed sign in', tone: 'warning' },
  AUTH_ADMIN_INITIALIZED: { label: 'Admin initialized', tone: 'accent' },
  AUTH_PASSWORD_CHANGED: { label: 'Password changed', tone: 'neutral' },
  TENANT_CREATED: { label: 'Tenant created', tone: 'accent' },
  SETTINGS_POLICY_CHANGED: { label: 'Policy changed', tone: 'info' },
  HOST_POWERED_OFF: { label: 'Host powered off', tone: 'warning' },
  HOST_POWERED_ON: { label: 'Host powered on', tone: 'success' },
  AUTOSCALE_TRIGGERED: { label: 'Auto-scale triggered', tone: 'accent' },
  AUTOSCALE_BLOCKED: { label: 'Auto-scale blocked', tone: 'danger' },
};

export const EVENT_TYPES = Object.keys(EVENT_META);

export function getEventMeta(type: string): EventMeta {
  return EVENT_META[type] || { label: type.replace(/_/g, ' ').toLowerCase(), tone: 'neutral' };
}

export const EVENT_TONE_CLASSES: Record<EventTone, string> = {
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  info: 'bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20',
  warning: 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20',
  danger: 'bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/20',
  accent: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/20',
  neutral: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600/30',
};

export function policyLabel(policy: string): string {
  if (policy === 'best-fit') return 'Best-Fit';
  if (policy === 'first-fit') return 'First-Fit';
  return policy;
}

export const VM_STATUS_CLASSES: Record<string, string> = {
  running: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  stopped: 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20',
  terminated: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600/30',
  online: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  powered_off: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600/30',
};
