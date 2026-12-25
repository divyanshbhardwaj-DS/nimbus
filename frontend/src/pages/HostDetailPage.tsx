import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Cpu,
  Gauge,
  MemoryStick,
  Power,
  PowerOff,
  RefreshCw,
  Server,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useToast } from '../context/ToastContext';
import { formatDateTime, formatPercent, formatTime } from '../lib/format';
import { VM_STATUS_CLASSES } from '../lib/events';
import type { HostDetailResponse } from '../types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  ProgressBar,
  StatCard,
  utilizationTone,
} from '../components/ui';

const TOOLTIP_STYLE = {
  backgroundColor: '#0f172a',
  border: 'none',
  borderRadius: 10,
  color: '#f8fafc',
  fontSize: 12,
  padding: '8px 12px',
};

export function HostDetailPage() {
  const { id = '' } = useParams();
  const { success, error: toastError } = useToast();
  const [busy, setBusy] = useState(false);

  const { data, loading, error, initialLoading, reload } = useApiData<HostDetailResponse>(
    async () => (await api.get<HostDetailResponse>(`/api/hosts/${encodeURIComponent(id)}`)).data,
    [id]
  );

  const toggleStatus = async () => {
    if (!data) return;
    const nextStatus = data.host.status === 'online' ? 'powered_off' : 'online';
    setBusy(true);
    try {
      await api.patch(`/api/hosts/${data.host.id}/status`, { status: nextStatus });
      success(
        nextStatus === 'online' ? `${data.host.name} is online` : `${data.host.name} powered off`,
        nextStatus === 'online' ? 'The host can accept new VMs again.' : 'The host no longer accepts new VMs.'
      );
      reload();
    } catch (err) {
      toastError('Could not change host status', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const backLink = (
    <Link
      to="/hosts"
      className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
    >
      <ArrowLeft className="h-4 w-4" /> All hosts
    </Link>
  );

  if (initialLoading) {
    return (
      <div>
        {backLink}
        <LoadingBlock label="Loading host detail…" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div>
        {backLink}
        <ErrorBanner message={error} onRetry={reload} />
      </div>
    );
  }

  if (!data) {
    return (
      <div>
        {backLink}
        <Card>
          <EmptyState title="Host not found" description="The requested host does not exist." />
        </Card>
      </div>
    );
  }

  const { host, vms, utilizationHistory } = data;
  const offline = host.status === 'powered_off';
  const activeVms = host.runningVms + host.stoppedVms;
  const chartData = utilizationHistory.map((point) => ({
    ...point,
    label: formatTime(point.timestamp),
  }));
  const latest = utilizationHistory[utilizationHistory.length - 1];

  return (
    <div>
      {backLink}
      <PageHeader
        title={host.name}
        subtitle={`${host.id} · host order #${host.order} · ${host.cpuCapacityCores} physical cores · ${host.ramCapacityGB} GB physical RAM`}
        actions={
          <>
            <Badge
              className={
                offline
                  ? 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600/30'
                  : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20'
              }
            >
              {offline ? 'Powered off' : 'Online'}
            </Badge>
            <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            <Button
              variant={offline ? 'primary' : 'outline'}
              loading={busy}
              disabled={!offline && activeVms > 0}
              title={!offline && activeVms > 0 ? 'Power off is blocked while VMs are assigned to this host.' : undefined}
              onClick={toggleStatus}
              icon={offline ? <Power className="h-4 w-4" /> : <PowerOff className="h-4 w-4" />}
            >
              {offline ? 'Bring online' : 'Power off'}
            </Button>
          </>
        }
      />

      {error ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-6" /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="vCPU allocated"
          value={`${host.usedVcpu} / ${host.vcpuCapacity}`}
          hint={`${host.freeVcpu} vCPU free · ${formatPercent(host.cpuUtilizationPercent)} used`}
          icon={<Cpu className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="RAM allocated"
          value={`${host.usedRamGB} / ${host.ramCapacityGB} GB`}
          hint={`${host.freeRamGB} GB free · ${formatPercent(host.ramUtilizationPercent)} used`}
          icon={<MemoryStick className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label="Assigned VMs"
          value={host.runningVms + host.stoppedVms}
          hint={`${host.runningVms} running · ${host.stoppedVms} stopped`}
          icon={<Server className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label="Latest sample"
          value={latest ? formatPercent(latest.cpuUtilizationPercent) : '—'}
          hint={latest ? `CPU at ${formatDateTime(latest.timestamp)}` : 'No persisted sample yet'}
          icon={<Gauge className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Utilization history</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Snapshots persisted on every VM lifecycle, migration and host power-state change (latest 72 points).
          </p>
          <div className="mt-5">
            {chartData.length ? (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="cpuGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="ramGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#22c55e" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} minTickGap={24} />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 12, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value) => `${value}%`}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(value) => `${Number(value).toFixed(1)}%`}
                      labelFormatter={(label) => `At ${label}`}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
                    <Area type="monotone" dataKey="cpuUtilizationPercent" name="CPU" stroke="#6366f1" strokeWidth={2} fill="url(#cpuGradient)" />
                    <Area type="monotone" dataKey="ramUtilizationPercent" name="RAM" stroke="#22c55e" strokeWidth={2} fill="url(#ramGradient)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState
                title="No history yet"
                description="Create, start, stop or migrate a VM on this host to record utilization samples."
              />
            )}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Capacity breakdown</h2>
          <div className="mt-5 space-y-5">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="text-slate-600 dark:text-slate-300">vCPU</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {host.usedVcpu} used · {host.freeVcpu} free
                </span>
              </div>
              <ProgressBar value={host.cpuUtilizationPercent} tone={utilizationTone(host.cpuUtilizationPercent)} />
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Virtual capacity {host.vcpuCapacity} vCPU ({host.cpuCapacityCores} cores × 1.5 overcommit).
              </p>
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="text-slate-600 dark:text-slate-300">RAM</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {host.usedRamGB} GB used · {host.freeRamGB} GB free
                </span>
              </div>
              <ProgressBar value={host.ramUtilizationPercent} tone={utilizationTone(host.ramUtilizationPercent)} />
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Physical capacity {host.ramCapacityGB} GB with no RAM overcommit.
              </p>
            </div>
          </div>
          <dl className="mt-6 space-y-3 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Host ID</dt>
              <dd className="font-mono text-xs font-medium text-slate-800 dark:text-slate-200">{host.id}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Placement order</dt>
              <dd className="font-medium text-slate-800 dark:text-slate-200">#{host.order}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Status</dt>
              <dd className="font-medium text-slate-800 dark:text-slate-200">{offline ? 'Powered off' : 'Online'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
              <dd className="font-medium text-slate-800 dark:text-slate-200">{formatDateTime(host.updatedAt)}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <Card className="mt-6">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Users className="h-4 w-4 text-indigo-500" />
              Assigned virtual machines
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Running and stopped VMs that retain this host. Terminated VMs are unassigned.
            </p>
          </div>
          <Badge>{vms.length} total</Badge>
        </div>
        {vms.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-slate-50/70 dark:bg-slate-800/40">
                <tr>
                  <th className="table-th">VM</th>
                  <th className="table-th">Tenant</th>
                  <th className="table-th">Spec</th>
                  <th className="table-th">Status</th>
                  <th className="table-th">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {vms.map((vm) => (
                  <tr key={vm.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="table-td">
                      <Link to={`/vms/${encodeURIComponent(vm.id)}`} className="font-semibold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400">
                        {vm.name}
                      </Link>
                      <p className="text-xs text-slate-400">{vm.id}</p>
                    </td>
                    <td className="table-td">{vm.tenant?.name || '—'}</td>
                    <td className="table-td">
                      {vm.vcpu} vCPU · {vm.ramGB} GB
                      <p className="text-xs text-slate-400">{vm.osImageName}</p>
                    </td>
                    <td className="table-td">
                      <Badge className={VM_STATUS_CLASSES[vm.status]}>{vm.status}</Badge>
                    </td>
                    <td className="table-td text-xs text-slate-500 dark:text-slate-400">{formatDateTime(vm.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="No VMs assigned"
            description="This host is empty and can be powered off during consolidation."
            action={
              <Link to="/vms?create=1" className="text-sm font-semibold text-indigo-600 hover:text-indigo-700">
                Create a VM
              </Link>
            }
          />
        )}
      </Card>
    </div>
  );
}
