import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  Gauge,
  HeartPulse,
  Layers,
  MemoryStick,
  Power,
  PowerOff,
  RefreshCw,
  Server,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useToast } from '../context/ToastContext';
import { formatINR, formatNumber, formatPercent, formatTime } from '../lib/format';
import type { Availability, ConsolidationResult, HeatmapResponse, Host } from '../types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PageHeader,
  ProgressBar,
  StatCard,
  utilizationTone,
} from '../components/ui';

interface HostsData {
  hosts: Host[];
  policy: string;
  availability: Availability & { allocationPolicy?: string };
  heatmap: HeatmapResponse;
}

const STATUS_BADGE: Record<string, string> = {
  online: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20',
  powered_off: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600/30',
};

function heatCell(percent: number): string {
  if (percent <= 0) return 'bg-slate-100 dark:bg-slate-800';
  if (percent < 35) return 'bg-emerald-300 dark:bg-emerald-500/60';
  if (percent < 65) return 'bg-amber-300 dark:bg-amber-500/70';
  if (percent < 85) return 'bg-orange-400 dark:bg-orange-500/80';
  return 'bg-rose-500 dark:bg-rose-500/90';
}

export function HostsPage() {
  const { success, error: toastError } = useToast();
  const [busyHost, setBusyHost] = useState<string | null>(null);
  const [consolidateOpen, setConsolidateOpen] = useState(false);
  const [consolidating, setConsolidating] = useState(false);
  const [consolidation, setConsolidation] = useState<ConsolidationResult | null>(null);

  const { data, loading, error, initialLoading, reload } = useApiData<HostsData>(async () => {
    const [hostsRes, availabilityRes, heatmapRes] = await Promise.all([
      api.get<{ items: Host[]; allocationPolicy: string }>('/api/hosts'),
      api.get<Availability>('/api/hosts/availability'),
      api.get<HeatmapResponse>('/api/hosts/heatmap', { params: { hours: 24 } }),
    ]);
    return {
      hosts: hostsRes.data.items,
      policy: hostsRes.data.allocationPolicy,
      availability: availabilityRes.data,
      heatmap: heatmapRes.data,
    };
  }, []);

  const toggleHostStatus = async (host: Host) => {
    const nextStatus = host.status === 'online' ? 'powered_off' : 'online';
    setBusyHost(host.id);
    try {
      await api.patch(`/api/hosts/${host.id}/status`, { status: nextStatus });
      success(
        nextStatus === 'online' ? `${host.name} is back online` : `${host.name} powered off`,
        nextStatus === 'online' ? 'New VMs can now be placed on this host.' : 'The host no longer accepts new VMs.'
      );
      reload();
    } catch (err) {
      toastError('Could not update host status', getErrorMessage(err));
    } finally {
      setBusyHost(null);
    }
  };

  const runConsolidation = async () => {
    setConsolidating(true);
    try {
      const res = await api.post<ConsolidationResult>('/api/hosts/consolidate', {});
      setConsolidation(res.data);
      setConsolidateOpen(false);
      success(
        'Consolidation complete',
        res.data.movedVms.length
          ? `${res.data.movedVms.length} VM${res.data.movedVms.length === 1 ? '' : 's'} packed · ${res.data.poweredOffHosts.length} host(s) powered off.`
          : `${res.data.poweredOffHosts.length} empty host(s) powered off.`
      );
      reload();
    } catch (err) {
      toastError('Consolidation failed', getErrorMessage(err));
    } finally {
      setConsolidating(false);
    }
  };

  if (initialLoading) {
    return (
      <div>
        <PageHeader title="Hosts" subtitle="Physical cluster inventory, capacity and power state." />
        <LoadingBlock label="Loading cluster hosts…" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div>
        <PageHeader title="Hosts" subtitle="Physical cluster inventory, capacity and power state." />
        <ErrorBanner message={error} onRetry={reload} />
      </div>
    );
  }

  const hosts = data?.hosts || [];
  const availability = data?.availability;
  const heatmap = data?.heatmap;

  return (
    <div>
      <PageHeader
        title="Hosts"
        subtitle="Four physical hosts in configured order. Placement uses the active allocation policy."
        actions={
          <>
            <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            <Button onClick={() => setConsolidateOpen(true)} icon={<Sparkles className="h-4 w-4" />}>
              Consolidate cluster
            </Button>
          </>
        }
      />

      {error ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-6" /> : null}

      {consolidation ? (
        <Card className="mb-6 border-emerald-200 bg-emerald-50/50 p-5 dark:border-emerald-500/30 dark:bg-emerald-500/5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300">
                <Zap className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Last consolidation result</h2>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
                  Policy: <span className="font-medium">{consolidation.policy}</span> · Moved{' '}
                  <span className="font-medium">{consolidation.movedVms.length}</span> VM(s) · Powered off{' '}
                  <span className="font-medium">{consolidation.poweredOffHosts.length || 'none'}</span>
                  {consolidation.poweredOffHosts.length ? ` (${consolidation.poweredOffHosts.join(', ')})` : ''}.
                </p>
                <p className="mt-1 text-sm text-emerald-700 dark:text-emerald-300">
                  Estimated savings: {consolidation.estimatedEnergySavings.kwhPerMonth} kWh/month ·{' '}
                  <span className="font-semibold">{formatINR(consolidation.estimatedEnergySavings.inrPerMonth)}/month</span>
                </p>
                {consolidation.movedVms.length ? (
                  <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {consolidation.movedVms.map((move) => (
                      <li key={`${move.vmId}-${move.toHost}`} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium">{move.name}</span>
                        <span className="text-slate-400">({move.vmId})</span>
                        <span>{move.fromHost}</span>
                        <ArrowRight className="h-3 w-3" />
                        <span>{move.toHost}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {consolidation.skipped.length ? (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    {consolidation.skipped.length} host(s) skipped or kept online — see audit events for details.
                  </p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              aria-label="Dismiss consolidation result"
              onClick={() => setConsolidation(null)}
              className="rounded-md p-1 text-slate-400 hover:bg-white/60 hover:text-slate-600 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Hosts online"
          value={`${availability?.onlineHosts ?? 0} / ${availability?.totalHosts ?? hosts.length}`}
          hint={`${availability?.physicalHosts ?? 4} physical hosts · ${availability?.physicalCpuCoresPerHost ?? 16} cores each`}
          icon={<Server className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="vCPU allocated"
          value={`${formatNumber(availability?.usedVcpu)} / ${formatNumber(availability?.totalVcpuCapacity)}`}
          hint={`${formatPercent(availability?.cpuUtilizationPercent)} used · ${(availability?.cpuOvercommitRatio ?? 1.5)}× overcommit`}
          icon={<Cpu className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label="RAM allocated"
          value={`${formatNumber(availability?.usedRamGB)} / ${formatNumber(availability?.totalRamGB)} GB`}
          hint={`${formatPercent(availability?.ramUtilizationPercent)} used · no RAM overcommit`}
          icon={<MemoryStick className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label="Largest single-host pool"
          value={`${formatNumber(availability?.largestFreeVcpu)} vCPU`}
          hint={`${formatNumber(availability?.largestFreeRamGB)} GB RAM free on one host`}
          icon={<Layers className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {hosts.map((host) => {
          const offline = host.status === 'powered_off';
          const hasVms = host.runningVms + host.stoppedVms > 0;
          return (
            <Card key={host.id} className={`p-5 ${offline ? 'opacity-90' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                      offline
                        ? 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                        : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300'
                    }`}
                  >
                    {offline ? <PowerOff className="h-5 w-5" /> : <HeartPulse className="h-5 w-5" />}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/hosts/${host.id}`}
                        className="text-base font-semibold text-slate-900 hover:text-indigo-600 dark:text-white dark:hover:text-indigo-400"
                      >
                        {host.name}
                      </Link>
                      <Badge className={STATUS_BADGE[host.status]}>{offline ? 'Powered off' : 'Online'}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {host.id} · order #{host.order} · {host.cpuCapacityCores} physical cores / {host.ramCapacityGB} GB
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    to={`/hosts/${host.id}`}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Details <ArrowRight className="h-3 w-3" />
                  </Link>
                  <Button
                    size="sm"
                    variant={offline ? 'secondary' : 'outline'}
                    loading={busyHost === host.id}
                    disabled={!offline && hasVms}
                    title={
                      !offline && hasVms
                        ? `Cannot power off: ${host.runningVms + host.stoppedVms} active VM(s) still assigned. Migrate or terminate them first.`
                        : undefined
                    }
                    onClick={() => toggleHostStatus(host)}
                    icon={offline ? <Power className="h-3.5 w-3.5" /> : <PowerOff className="h-3.5 w-3.5" />}
                  >
                    {offline ? 'Bring online' : 'Power off'}
                  </Button>
                </div>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="text-slate-600 dark:text-slate-300">vCPU allocation</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {host.usedVcpu} / {host.vcpuCapacity}
                      <span className="ml-1.5 text-xs font-normal text-slate-400">
                        ({host.freeVcpu} free · {formatPercent(host.cpuUtilizationPercent)})
                      </span>
                    </span>
                  </div>
                  <ProgressBar value={host.cpuUtilizationPercent} tone={utilizationTone(host.cpuUtilizationPercent)} />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="text-slate-600 dark:text-slate-300">RAM allocation</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {host.usedRamGB} / {host.ramCapacityGB} GB
                      <span className="ml-1.5 text-xs font-normal text-slate-400">
                        ({host.freeRamGB} GB free · {formatPercent(host.ramUtilizationPercent)})
                      </span>
                    </span>
                  </div>
                  <ProgressBar value={host.ramUtilizationPercent} tone={utilizationTone(host.ramUtilizationPercent)} />
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">{host.runningVms}</span> running ·{' '}
                  <span className="font-semibold text-amber-600 dark:text-amber-400">{host.stoppedVms}</span> stopped
                </span>
                <span>
                  {!offline && hasVms ? 'Power-off locked while VMs are assigned' : offline ? 'Not accepting new VMs' : 'Accepting VMs'}
                </span>
              </div>
            </Card>
          );
        })}
        {!hosts.length ? (
          <div className="lg:col-span-2">
            <Card>
              <EmptyState title="No hosts found" description="The cluster should initialize four hosts automatically." />
            </Card>
          </div>
        ) : null}
      </div>

      <Card className="mt-6 p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Gauge className="h-4 w-4 text-indigo-500" />
              Utilization heatmap
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Persisted snapshots recorded after every lifecycle, migration and power-state change in the last {heatmap?.hours ?? 24} hours (latest 28 samples per host).
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>0%</span>
            <span className="h-3 w-5 rounded-sm bg-slate-100 dark:bg-slate-800" />
            <span className="h-3 w-5 rounded-sm bg-emerald-300 dark:bg-emerald-500/60" />
            <span className="h-3 w-5 rounded-sm bg-amber-300 dark:bg-amber-500/70" />
            <span className="h-3 w-5 rounded-sm bg-orange-400 dark:bg-orange-500/80" />
            <span className="h-3 w-5 rounded-sm bg-rose-500" />
            <span>100% CPU</span>
          </div>
        </div>
        {heatmap?.hosts.length ? (
          <div className="space-y-3">
            {heatmap.hosts.map((row) => {
              const samples = row.samples.slice(-28);
              return (
                <div key={row.id} className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <div className="flex w-36 shrink-0 items-center justify-between gap-2 sm:justify-start">
                    <Link to={`/hosts/${row.id}`} className="text-sm font-medium text-slate-700 hover:text-indigo-600 dark:text-slate-200">
                      {row.name}
                    </Link>
                    <span className="text-xs text-slate-400">{formatPercent(row.cpuUtilizationPercent)}</span>
                  </div>
                  <div className="flex flex-1 flex-wrap gap-1">
                    {samples.length ? (
                      samples.map((sample, index) => (
                        <span
                          key={`${row.id}-${sample.timestamp}-${index}`}
                          title={`${formatTime(sample.timestamp)} · CPU ${sample.cpuUtilizationPercent}% · RAM ${sample.ramUtilizationPercent}% · ${sample.runningVms} running VM(s)`}
                          className={`h-6 w-5 rounded-sm ${heatCell(sample.cpuUtilizationPercent)}`}
                        />
                      ))
                    ) : (
                      <span className="text-xs text-slate-400">No samples in this window yet.</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">No utilization samples recorded yet.</p>
        )}
      </Card>

      <Modal
        open={consolidateOpen}
        onClose={() => (consolidating ? undefined : setConsolidateOpen(false))}
        title="Consolidate the cluster"
        description="Pack Running VMs onto fewer hosts and power off the drained hosts."
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            <p className="font-medium text-slate-900 dark:text-slate-100">What will happen</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
              <li>Running VMs on lightly used hosts are live-migrated using the active <span className="font-medium">Best-Fit</span> policy when available.</li>
              <li>Emptied hosts are powered off, keeping at least one host online.</li>
              <li>Hosts with stopped VMs or nowhere to move workloads are skipped.</li>
              <li>Every move and power-off is recorded in the audit log.</li>
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConsolidateOpen(false)} disabled={consolidating}>
              Cancel
            </Button>
            <Button onClick={runConsolidation} loading={consolidating} icon={<Sparkles className="h-4 w-4" />}>
              Run consolidation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
