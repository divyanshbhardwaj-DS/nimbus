import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Info,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime, formatPercent } from '../lib/format';
import type {
  AutoScalingEvaluateResponse,
  AutoScalingGroupItem,
  AutoScalingListResponse,
  OsImage,
  SettingsResponse,
  Tenant,
} from '../types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PageHeader,
} from '../components/ui';

interface AutoscalingPageData {
  list: AutoScalingListResponse;
  osImages: OsImage[];
  limits: SettingsResponse['system']['vmLimits'];
  defaults: SettingsResponse['system']['autoscaling'];
  tenants: Tenant[];
}

interface GroupForm {
  name: string;
  tenantId: string;
  osImage: string;
  vcpu: string;
  ramGB: string;
  namePrefix: string;
  thresholdPercent: string;
  cooldownSeconds: string;
  maxVms: string;
  enabled: boolean;
}

const FALLBACK_FORM: GroupForm = {
  name: '',
  tenantId: '',
  osImage: 'ubuntu-24.04',
  vcpu: '2',
  ramGB: '4',
  namePrefix: '',
  thresholdPercent: '80',
  cooldownSeconds: '300',
  maxVms: '5',
  enabled: true,
};

export function AutoscalingPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { success, info, error: toastError } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AutoScalingGroupItem | null>(null);
  const [form, setForm] = useState<GroupForm>(FALLBACK_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AutoScalingGroupItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyGroup, setBusyGroup] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<AutoScalingEvaluateResponse | null>(null);

  const { data, loading, error, initialLoading, reload } = useApiData<AutoscalingPageData>(async () => {
    const [listRes, settingsRes] = await Promise.all([
      api.get<AutoScalingListResponse>('/api/autoscaling'),
      api.get<SettingsResponse>('/api/settings'),
    ]);
    let tenants: Tenant[] = [];
    if (isAdmin) {
      tenants = (await api.get<{ items: Tenant[] }>('/api/tenants')).data.items;
    }
    return {
      list: listRes.data,
      osImages: settingsRes.data.system.osImages,
      limits: settingsRes.data.system.vmLimits,
      defaults: settingsRes.data.system.autoscaling,
      tenants,
    };
  }, [isAdmin]);

  const groups = data?.list.items || [];
  const defaults = data?.defaults;
  const limits = data?.limits || { minVcpu: 1, maxVcpu: 24, minRamGB: 1, maxRamGB: 32 };
  const osImages = data?.osImages || [];
  const tenants = data?.tenants || [];

  useEffect(() => {
    if (modalOpen || editing) return;
    setForm({
      ...FALLBACK_FORM,
      osImage: osImages[0]?.id || 'ubuntu-24.04',
      tenantId: isAdmin ? tenants[0]?.id || '' : '',
      thresholdPercent: String(defaults?.defaultThresholdPercent ?? 80),
      cooldownSeconds: String(defaults?.defaultCooldownSeconds ?? 300),
      maxVms: String(defaults?.defaultMaxVms ?? 5),
    });
  }, [modalOpen, editing, isAdmin, tenants, osImages, defaults]);

  const openCreate = () => {
    setEditing(null);
    setFormError(null);
    setForm({
      ...FALLBACK_FORM,
      osImage: osImages[0]?.id || 'ubuntu-24.04',
      tenantId: isAdmin ? tenants[0]?.id || '' : '',
      thresholdPercent: String(defaults?.defaultThresholdPercent ?? 80),
      cooldownSeconds: String(defaults?.defaultCooldownSeconds ?? 300),
      maxVms: String(defaults?.defaultMaxVms ?? 5),
    });
    setModalOpen(true);
  };

  const openEdit = (group: AutoScalingGroupItem) => {
    setEditing(group);
    setFormError(null);
    setForm({
      name: group.name,
      tenantId: group.tenant?.id || '',
      osImage: group.template.osImage,
      vcpu: String(group.template.vcpu),
      ramGB: String(group.template.ramGB),
      namePrefix: group.template.namePrefix,
      thresholdPercent: String(group.thresholdPercent),
      cooldownSeconds: String(group.cooldownSeconds),
      maxVms: String(group.maxVms),
      enabled: group.enabled,
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setEditing(null);
    setFormError(null);
  };

  const validateForm = (): string | null => {
    const name = form.name.trim();
    const prefix = form.namePrefix.trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
    const vcpu = Number(form.vcpu);
    const ramGB = Number(form.ramGB);
    const threshold = Number(form.thresholdPercent);
    const cooldown = Number(form.cooldownSeconds);
    const maxVms = Number(form.maxVms);
    if (name.length < 2 || name.length > 80) return 'Group name must be between 2 and 80 characters.';
    if (isAdmin && !editing && !form.tenantId) return 'Select the tenant that will own this auto-scaling group.';
    if (!prefix || prefix.length > 40) return 'VM name prefix must be between 1 and 40 characters.';
    if (!osImages.some((image) => image.id === form.osImage)) return 'Select a supported OS image.';
    if (!Number.isInteger(vcpu) || vcpu < limits.minVcpu || vcpu > limits.maxVcpu) return `Template vCPU must be a whole number between ${limits.minVcpu} and ${limits.maxVcpu}.`;
    if (!Number.isFinite(ramGB) || ramGB < limits.minRamGB || ramGB > limits.maxRamGB) return `Template RAM must be between ${limits.minRamGB} and ${limits.maxRamGB} GB.`;
    if (!Number.isFinite(threshold) || threshold < 1 || threshold > 100) return 'CPU threshold must be between 1 and 100 percent.';
    if (!Number.isInteger(cooldown) || cooldown < 0 || cooldown > 86400) return 'Cooldown must be a whole number of seconds between 0 and 86400.';
    if (!Number.isInteger(maxVms) || maxVms < 1 || maxVms > 50) return 'Maximum VMs must be a whole number between 1 and 50.';
    return null;
  };

  const saveGroup = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const validation = validateForm();
    if (validation) {
      setFormError(validation);
      return;
    }
    const prefix = form.namePrefix.trim() || form.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
    const payload = {
      name: form.name.trim(),
      osImage: form.osImage,
      vcpu: Number(form.vcpu),
      ramGB: Number(form.ramGB),
      namePrefix: prefix,
      thresholdPercent: Number(form.thresholdPercent),
      cooldownSeconds: Number(form.cooldownSeconds),
      maxVms: Number(form.maxVms),
      enabled: form.enabled,
    };

    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/api/autoscaling/${editing.id}`, payload);
        success('Auto-scaling group updated', `"${payload.name}" will use the new template and limits immediately.`);
      } else {
        const body = isAdmin ? { ...payload, tenantId: form.tenantId } : payload;
        await api.post('/api/autoscaling', body);
        success('Auto-scaling group created', `"${payload.name}" is now active and will be evaluated against cluster CPU usage.`);
      }
      setModalOpen(false);
      setEditing(null);
      reload();
    } catch (err) {
      const message = getErrorMessage(err);
      setFormError(message);
      toastError(editing ? 'Could not update group' : 'Could not create group', message);
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (group: AutoScalingGroupItem) => {
    setBusyGroup(group.id);
    try {
      await api.patch(`/api/autoscaling/${group.id}`, { enabled: !group.enabled });
      success(!group.enabled ? `"${group.name}" enabled` : `"${group.name}" paused`, !group.enabled ? 'It will be included in auto-scaling evaluations.' : 'It will be skipped until re-enabled.');
      reload();
    } catch (err) {
      toastError('Could not update group', getErrorMessage(err));
    } finally {
      setBusyGroup(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/autoscaling/${deleteTarget.id}`);
      success(`"${deleteTarget.name}" deleted`, 'VMs created by the group were kept and simply unlinked from it.');
      setDeleteTarget(null);
      reload();
    } catch (err) {
      toastError('Could not delete group', getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const evaluateNow = async () => {
    setEvaluating(true);
    try {
      const res = await api.post<AutoScalingEvaluateResponse>('/api/autoscaling/evaluate', {});
      setEvaluation(res.data);
      const scaled = res.data.results.filter((item) => item.scaled).length;
      if (scaled > 0) {
        success(`Evaluated ${res.data.results.length} group(s)`, `${scaled} new VM${scaled === 1 ? '' : 's'} created by auto-scaling.`);
      } else if (res.data.results.length === 0) {
        info('No enabled groups', 'Create an enabled auto-scaling group before evaluating.');
      } else {
        info('No scaling action taken', 'Every enabled group was skipped by threshold, cooldown, max-VM cap or capacity.');
      }
      reload();
    } catch (err) {
      toastError('Evaluation failed', getErrorMessage(err));
    } finally {
      setEvaluating(false);
    }
  };

  const selectedTenantId = form.tenantId || tenants[0]?.id || '';
  const previewPrefix = form.namePrefix.trim() || form.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'group';

  if (initialLoading) {
    return (
      <div>
        <PageHeader title="Auto-scaling" subtitle="Scale VM fleets automatically when cluster CPU utilization crosses a threshold." />
        <LoadingBlock label="Loading auto-scaling groups…" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div>
        <PageHeader title="Auto-scaling" subtitle="Scale VM fleets automatically when cluster CPU utilization crosses a threshold." />
        <ErrorBanner message={error} onRetry={reload} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Auto-scaling"
        subtitle="Create VM fleet templates that add a new VM when average cluster CPU utilization reaches your threshold, within cooldown, max-VM and capacity limits."
        actions={
          <>
            <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            <Button variant="secondary" onClick={evaluateNow} loading={evaluating} icon={<Play className="h-4 w-4" />}>
              Evaluate now
            </Button>
            <Button onClick={openCreate} icon={<Plus className="h-4 w-4" />}>
              New group
            </Button>
          </>
        }
      />

      {error && data ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-5" /> : null}

      <Card className="mb-5 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Cluster CPU utilization right now</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {data?.list.thresholdMetric || 'Average CPU utilization across online hosts'}
                {isAdmin ? ' · evaluates every enabled group across all tenants' : ' · evaluates your enabled groups'} · background polling every{' '}
                {Math.round((defaults?.pollIntervalMs ?? 30000) / 1000)}s
              </p>
            </div>
          </div>
          <p className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            {formatPercent(data?.list.clusterCpuUtilizationPercent)}
          </p>
        </div>
      </Card>

      {evaluation ? (
        <Card className="mb-6 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                <CalendarClock className="h-4 w-4 text-indigo-500" />
                Last evaluation result
              </h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                {formatDateTime(evaluation.evaluatedAt)} · cluster CPU {formatPercent(evaluation.clusterCpuUtilizationPercent)} ·{' '}
                {evaluation.results.length} enabled group(s) evaluated
              </p>
            </div>
            <button
              type="button"
              aria-label="Dismiss evaluation result"
              onClick={() => setEvaluation(null)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {evaluation.results.length ? (
            <ul className="mt-4 space-y-2.5">
              {evaluation.results.map((result) => (
                <li
                  key={result.groupId}
                  className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"
                >
                  <div className="flex items-start gap-2.5">
                    {result.scaled ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{result.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{result.reason}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pl-6 sm:pl-0">
                    <Badge
                      className={
                        result.scaled
                          ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20'
                          : 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600/30'
                      }
                    >
                      {result.scaled ? 'VM created' : 'No action'}
                    </Badge>
                    {result.vm ? (
                      <Link
                        to={`/vms/${encodeURIComponent(result.vm.id)}`}
                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                      >
                        {result.vm.name} →
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">No enabled auto-scaling groups were evaluated.</p>
          )}
        </Card>
      ) : null}

      {groups.length ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {groups.map((group) => {
            const saturation = group.maxVms ? Math.min(100, (group.activeVms / group.maxVms) * 100) : 0;
            return (
              <Card key={group.id} className={`p-5 ${!group.enabled ? 'opacity-80' : ''}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white">{group.name}</h2>
                      <Badge
                        className={
                          group.enabled
                            ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20'
                            : 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600/30'
                        }
                      >
                        {group.enabled ? 'Enabled' : 'Paused'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Tenant · {group.tenant?.name || 'Unknown'} {group.tenant?.email ? `(${group.tenant.email})` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="outline" loading={busyGroup === group.id} onClick={() => toggleEnabled(group)}>
                      {group.enabled ? 'Pause' : 'Enable'}
                    </Button>
                    <button
                      type="button"
                      aria-label={`Edit ${group.name}`}
                      title="Edit group"
                      onClick={() => openEdit(group)}
                      className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${group.name}`}
                      title="Delete group"
                      onClick={() => setDeleteTarget(group)}
                      className="rounded-lg p-2 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Trigger</p>
                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">≥ {group.thresholdPercent}%</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">cluster CPU</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Cooldown</p>
                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{group.cooldownSeconds}s</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">between attempts</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Active VMs</p>
                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                      {group.activeVms} / {group.maxVms}
                    </p>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div
                        className={`h-full rounded-full ${group.activeVms >= group.maxVms ? 'bg-amber-500' : 'bg-indigo-500'}`}
                        style={{ width: `${saturation}%` }}
                      />
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Last scaled</p>
                    <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                      {group.lastScaledAt ? formatDateTime(group.lastScaledAt) : 'Never'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Attempt: {group.lastAttemptAt ? formatDateTime(group.lastAttemptAt) : 'Never'}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Adds VM:</span>
                  <Badge>{group.template.vcpu} vCPU · {group.template.ramGB} GB RAM</Badge>
                  <Badge>{osImages.find((image) => image.id === group.template.osImage)?.name || group.template.osImage}</Badge>
                  <span className="text-slate-500 dark:text-slate-400">
                    named <span className="font-mono text-slate-700 dark:text-slate-300">{group.template.namePrefix}-N</span>
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={<CalendarClock className="h-5 w-5" />}
            title="No auto-scaling groups yet"
            description="Create a group with a VM template and CPU threshold. When cluster CPU utilization meets or exceeds the threshold — and cooldown and max-VM limits allow — a new VM is provisioned through the normal allocation policy."
            action={
              <Button onClick={openCreate} icon={<Plus className="h-4 w-4" />}>
                Create auto-scaling group
              </Button>
            }
          />
        </Card>
      )}

      <Card className="mt-6 p-5">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
          <div className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">How evaluation works</p>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>Utilization is measured as allocated vCPU on online hosts divided by total online vCPU capacity.</li>
              <li>For each enabled group, a check runs only if active VMs are below the max-VM cap and the cooldown window has elapsed since the last attempt.</li>
              <li>When utilization is at or above the threshold, a VM named <span className="font-mono">{previewPrefix}-1</span>, <span className="font-mono">{previewPrefix}-2</span>, … is created in Running state using the active allocation policy.</li>
              <li>Allocation is atomic: if capacity is exhausted the attempt is rejected, logged as AUTOSCALE_BLOCKED, and the VM count is unchanged.</li>
              <li>Disabling a group skips it; deleting a group keeps its VMs but unlinks them.</li>
            </ul>
          </div>
        </div>
      </Card>

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editing ? `Edit ${editing.name}` : 'Create auto-scaling group'}
        description={editing ? 'Update the trigger, template or limits for this group.' : 'Define the VM template and scaling trigger. Auto-scaling creates VMs only when explicitly enabled and evaluated.'}
        size="lg"
      >
        <form onSubmit={saveGroup} className="space-y-4">
          {formError ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              {formError}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="as-name" className="label">
                Group name
              </label>
              <input
                id="as-name"
                className="input"
                placeholder="e.g. Web Tier"
                required
                minLength={2}
                maxLength={80}
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div>
              <label htmlFor="as-prefix" className="label">
                VM name prefix
              </label>
              <input
                id="as-prefix"
                className="input"
                placeholder="Defaults to a slug of the group name"
                maxLength={40}
                value={form.namePrefix}
                onChange={(e) => setForm((prev) => ({ ...prev, namePrefix: e.target.value }))}
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                New VMs will be named <span className="font-mono">{previewPrefix}-1</span>, <span className="font-mono">{previewPrefix}-2</span>, …
              </p>
            </div>
          </div>

          {isAdmin ? (
            <div>
              <label htmlFor="as-tenant" className="label">
                Owning tenant
              </label>
              {editing ? (
                <input id="as-tenant" className="input" disabled value={`${editing.tenant?.name || ''} (${editing.tenant?.email || ''})`} />
              ) : tenants.length ? (
                <select
                  id="as-tenant"
                  className="input"
                  required
                  value={selectedTenantId}
                  onChange={(e) => setForm((prev) => ({ ...prev, tenantId: e.target.value }))}
                >
                  {tenants.map((tenant) => (
                    <option key={tenant.id} value={tenant.id}>
                      {tenant.name} ({tenant.email})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  No tenants exist yet. <Link to="/tenants" onClick={closeModal} className="font-semibold underline">Create a tenant first.</Link>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              Owner: <span className="font-semibold text-slate-900 dark:text-slate-100">{user?.tenant?.name}</span> (your tenant)
            </div>
          )}

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">VM template</p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="as-os" className="label">
                  OS image
                </label>
                <select
                  id="as-os"
                  className="input"
                  value={form.osImage}
                  onChange={(e) => setForm((prev) => ({ ...prev, osImage: e.target.value }))}
                >
                  {osImages.map((image) => (
                    <option key={image.id} value={image.id}>
                      {image.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="as-vcpu" className="label">
                  vCPU
                </label>
                <input
                  id="as-vcpu"
                  type="number"
                  className="input"
                  min={limits.minVcpu}
                  max={limits.maxVcpu}
                  step={1}
                  required
                  value={form.vcpu}
                  onChange={(e) => setForm((prev) => ({ ...prev, vcpu: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="as-ram" className="label">
                  RAM (GB)
                </label>
                <input
                  id="as-ram"
                  type="number"
                  className="input"
                  min={limits.minRamGB}
                  max={limits.maxRamGB}
                  step={0.5}
                  required
                  value={form.ramGB}
                  onChange={(e) => setForm((prev) => ({ ...prev, ramGB: e.target.value }))}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Each auto-scaled VM is billed like any other VM: ₹3 per vCPU-hour + ₹0.50 per GB-hour while Running.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Scaling rules</p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="as-threshold" className="label">
                  CPU threshold (%)
                </label>
                <input
                  id="as-threshold"
                  type="number"
                  className="input"
                  min={1}
                  max={100}
                  step={1}
                  required
                  value={form.thresholdPercent}
                  onChange={(e) => setForm((prev) => ({ ...prev, thresholdPercent: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="as-cooldown" className="label">
                  Cooldown (seconds)
                </label>
                <input
                  id="as-cooldown"
                  type="number"
                  className="input"
                  min={0}
                  max={86400}
                  step={1}
                  required
                  value={form.cooldownSeconds}
                  onChange={(e) => setForm((prev) => ({ ...prev, cooldownSeconds: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="as-max" className="label">
                  Max active VMs
                </label>
                <input
                  id="as-max"
                  type="number"
                  className="input"
                  min={1}
                  max={50}
                  step={1}
                  required
                  value={form.maxVms}
                  onChange={(e) => setForm((prev) => ({ ...prev, maxVms: e.target.value }))}
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              A VM is added only when cluster CPU utilization is at least the threshold, active VMs are below the maximum, and the cooldown since the
              last attempt has elapsed. Stopped and Running VMs count toward the maximum; terminated VMs do not.
            </p>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800"
              checked={form.enabled}
              onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
            />
            <span>
              <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">Enabled</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                Include this group in manual and background evaluations.
              </span>
            </span>
          </label>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={closeModal} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={isAdmin && !editing && tenants.length === 0} icon={editing ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}>
              {editing ? 'Save changes' : 'Create group'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => (deleting ? undefined : setDeleteTarget(null))}
        title={`Delete ${deleteTarget?.name || 'auto-scaling group'}?`}
        description="This removes the group and unlinks its VMs."
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {deleteTarget && deleteTarget.activeVms > 0
              ? `This group currently has ${deleteTarget.activeVms} active VM(s). They will not be deleted — they remain in your VM list and continue running or stopped — but they will no longer be named as part of this group.`
              : 'No VMs will be deleted. Any VMs previously created by this group remain in your VM list unlinked.'}
          </p>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
            Audit events already recorded for this group are retained.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDelete} loading={deleting} icon={<Trash2 className="h-4 w-4" />}>
              Delete group
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
