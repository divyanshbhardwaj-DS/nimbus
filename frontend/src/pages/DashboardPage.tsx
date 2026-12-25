import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  CalendarClock,
  Cpu,
  CreditCard,
  Gauge,
  IndianRupee,
  MemoryStick,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { formatINR, formatNumber, formatPercent, formatPeriod } from '../lib/format';
import { policyLabel } from '../lib/events';
import type { DashboardOverview } from '../types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LinkButton,
  LoadingBlock,
  PageHeader,
  ProgressBar,
  StatCard,
  utilizationTone,
} from '../components/ui';
import { EventTimeline } from '../components/EventTimeline';

const TOOLTIP_STYLE = {
  backgroundColor: '#0f172a',
  border: 'none',
  borderRadius: 10,
  color: '#f8fafc',
  fontSize: 12,
  padding: '8px 12px',
};

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function AdminDashboard({ data }: { data: DashboardOverview }) {
  const summary = data.hostsSummary;
  const hosts = data.hosts || [];
  const chartData = hosts.map((host) => ({
    name: host.name.replace(/^Host\s*/i, 'H') || host.id,
    id: host.id,
    CPU: host.cpuUtilizationPercent,
    RAM: host.ramUtilizationPercent,
    status: host.status,
  }));

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Running VMs"
          value={data.vms.running}
          hint={`${data.vms.total} total · ${data.vms.stopped} stopped · ${data.vms.terminated} terminated`}
          icon={<Server className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="Cluster CPU utilization"
          value={formatPercent(summary?.cpuUtilizationPercent)}
          hint={`${formatNumber(summary?.usedVcpu)} of ${formatNumber(summary?.totalVcpuCapacity)} vCPU allocated`}
          icon={<Cpu className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label={`Estimated revenue · ${formatPeriod(data.revenue.period)}`}
          value={formatINR(data.revenue.monthlyEstimated)}
          hint="CPU + RAM charges accrued this UTC month"
          icon={<IndianRupee className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label="Active hosts"
          value={`${summary?.online ?? 0} / ${summary?.total ?? 0}`}
          hint={
            summary?.poweredOff
              ? `${summary.poweredOff} host${summary.poweredOff === 1 ? '' : 's'} powered off · ${formatNumber(summary.totalRamGB)} GB RAM total`
              : `All hosts online · ${formatNumber(summary?.totalRamGB ?? 0)} GB RAM total`
          }
          icon={<Gauge className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                <BarChart3 className="h-4 w-4 text-indigo-500" />
                Host utilization
              </h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                Live vCPU and RAM consumption against each physical host&apos;s capacity.
              </p>
            </div>
            <Badge className="bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/20">
              Policy · {policyLabel(data.policy)}
            </Badge>
          </div>
          {chartData.length ? (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(value) => `${value}%`}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    cursor={{ fill: 'rgba(99, 102, 241, 0.06)' }}
                    formatter={(value) => `${Number(value).toFixed(1)}%`}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} />
                  <Bar dataKey="CPU" fill="#6366f1" radius={[6, 6, 0, 0]} maxBarSize={42} />
                  <Bar dataKey="RAM" fill="#22c55e" radius={[6, 6, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              icon={<Server className="h-5 w-5" />}
              title="No hosts found"
              description="The cluster should register four hosts automatically at startup."
            />
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>
              L2 Capacity: {formatNumber(summary?.totalRamGB)} GB RAM total · {formatNumber(summary?.usedRamGB)} GB allocated · CPU overcommit handles
              vCPU pooling
            </span>
            <Link to="/hosts" className="font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400">
              Inspect hosts →
            </Link>
          </div>
        </Card>

        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                  <CreditCard className="h-4 w-4 text-emerald-500" /> Revenue snapshot
                </h2>
                <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{formatPeriod(data.revenue.period)} · {data.revenue.currency}</p>
              </div>
              <Badge>{data.revenue.tenantCount} tenant(s)</Badge>
            </div>
            <p className="mt-4 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">{formatINR(data.revenue.monthlyEstimated)}</p>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">CPU charges</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatINR(data.revenue.cpuCharges)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">RAM charges</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatINR(data.revenue.ramCharges)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Derived from persisted VM lifecycle events. Migration never resets billing and stopped periods accrue nothing.
            </p>
            <Link
              to="/billing"
              className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
            >
              Open billing reports <ArrowRight className="h-3 w-3" />
            </Link>
          </Card>

          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick actions</h2>
            <div className="mt-3 space-y-2">
              {[
                { to: '/vms?create=1', label: 'Provision a VM', icon: Plus, hint: 'Best-Fit or First-Fit placement' },
                { to: '/hosts', label: 'Consolidate cluster', icon: Sparkles, hint: 'Pack VMs and power off empty hosts' },
                { to: '/autoscaling', label: 'Auto-scaling groups', icon: CalendarClock, hint: 'Scale fleets on CPU thresholds' },
                { to: '/assistant', label: 'Ask the VM assistant', icon: Bot, hint: 'Describe a lab in plain English' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">{item.label}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">{item.hint}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </Card>
        </div>
      </div>

      <Card className="mt-6 p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Activity className="h-4 w-4 text-indigo-500" /> Recent activity
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Latest lifecycle, allocation, migration and admin events cluster-wide.</p>
          </div>
          <Link to="/events" className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400">
            View all events →
          </Link>
        </div>
        <EventTimeline
          events={data.recentEvents.slice(0, 8)}
          emptyTitle="No events yet"
          emptyDescription="Create a VM, change policy or migrate a workload to populate the audit trail."
        />
      </Card>
    </>
  );
}

function TenantDashboard({ data }: { data: DashboardOverview }) {
  const availability = data.availability;
  const resources = data.resources || { usedVcpu: 0, usedRamGB: 0 };
  const vms = data.vms;

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Running VMs"
          value={vms.running}
          hint={`${vms.total} total · ${vms.stopped} stopped · ${vms.terminated} terminated`}
          icon={<Server className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="My vCPU allocation"
          value={resources.usedVcpu}
          hint={`${formatNumber(availability?.availableVcpu)} vCPU free cluster-wide`}
          icon={<Cpu className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label="My RAM allocation"
          value={`${formatNumber(resources.usedRamGB)} GB`}
          hint={`${formatNumber(availability?.availableRamGB)} GB free cluster-wide`}
          icon={<MemoryStick className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label={`Charges · ${formatPeriod(data.revenue.period)}`}
          value={formatINR(data.revenue.monthlyEstimated)}
          hint={`CPU ${formatINR(data.revenue.cpuCharges)} · RAM ${formatINR(data.revenue.ramCharges)}`}
          icon={<IndianRupee className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                <Gauge className="h-4 w-4 text-indigo-500" /> Cluster capacity
              </h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                Live capacity across the cluster. The allocation engine checks a single host can fit your next VM.
              </p>
            </div>
            <Badge className="bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/20">
              Policy · {policyLabel(data.policy)}
            </Badge>
          </div>

          <div className="space-y-5">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-slate-600 dark:text-slate-300">vCPU allocated</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {formatNumber(availability?.usedVcpu)} / {formatNumber(availability?.totalVcpuCapacity)} vCPU ({formatPercent(availability?.cpuUtilizationPercent)})
                </span>
              </div>
              <ProgressBar value={availability?.cpuUtilizationPercent ?? 0} tone={utilizationTone(availability?.cpuUtilizationPercent ?? 0)} />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {formatNumber(availability?.availableVcpu)} vCPU free · largest single-host pool {formatNumber(availability?.largestFreeVcpu)} vCPU
              </p>
            </div>
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-slate-600 dark:text-slate-300">RAM allocated</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {formatNumber(availability?.usedRamGB)} / {formatNumber(availability?.totalRamGB)} GB ({formatPercent(availability?.ramUtilizationPercent)})
                </span>
              </div>
              <ProgressBar value={availability?.ramUtilizationPercent ?? 0} tone={utilizationTone(availability?.ramUtilizationPercent ?? 0)} />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {formatNumber(availability?.availableRamGB)} GB free · largest single-host pool {formatNumber(availability?.largestFreeRamGB)} GB · no RAM
                overcommit
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-4 dark:border-slate-800">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Online hosts</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                {availability?.onlineHosts ?? 0} / {availability?.totalHosts ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Free vCPU</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{formatNumber(availability?.availableVcpu)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Free RAM</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{formatNumber(availability?.availableRamGB)} GB</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Your VMs</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{vms.total}</p>
            </div>
          </div>
        </Card>

        <div className="space-y-6">
          <Card className="p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                  <CreditCard className="h-4 w-4 text-emerald-500" /> Billing snapshot
                </h2>
                <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{formatPeriod(data.revenue.period)} · {data.revenue.currency}</p>
              </div>
            </div>
            <p className="mt-4 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">{formatINR(data.revenue.monthlyEstimated)}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Charges accrued this UTC month across your VMs.</p>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">CPU charges</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatINR(data.revenue.cpuCharges)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">RAM charges</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatINR(data.revenue.ramCharges)}</dd>
              </div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                to="/billing"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white transition hover:bg-indigo-700"
              >
                <CreditCard className="h-3.5 w-3.5" /> View bill
              </Link>
              <Link
                to="/billing"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Download CSV
              </Link>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick actions</h2>
            <div className="mt-3 space-y-2">
              {[
                { to: '/vms?create=1', label: 'Provision a VM', icon: Plus, hint: 'Starts Running on the best available host' },
                { to: '/vms', label: 'Manage my VMs', icon: Server, hint: 'Start, stop or terminate' },
                { to: '/autoscaling', label: 'Auto-scaling groups', icon: CalendarClock, hint: 'Scale your fleet on CPU thresholds' },
                { to: '/assistant', label: 'VM assistant', icon: Bot, hint: 'Turn a lab description into a VM spec' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">{item.label}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">{item.hint}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </Card>
        </div>
      </div>

      <Card className="mt-6 p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Activity className="h-4 w-4 text-indigo-500" /> Recent activity
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Latest events for {data.tenant?.name || 'your tenant'}. You only ever see your own tenant&apos;s VMs and audit trail.
            </p>
          </div>
          <Link to="/events" className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400">
            View all events →
          </Link>
        </div>
        <EventTimeline
          events={data.recentEvents.slice(0, 8)}
          emptyTitle="No activity yet"
          emptyDescription="Create your first VM and its lifecycle events will appear here."
        />
      </Card>
    </>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const { data, loading, error, initialLoading, reload } = useApiData<DashboardOverview>(
    async () => (await api.get<DashboardOverview>('/api/dashboard/overview')).data,
    []
  );

  const isAdmin = user?.role === 'admin';

  const header = (
    <PageHeader
      title={`${greeting()}, ${user?.name?.split(' ')[0] || 'there'}`}
      subtitle={
        isAdmin
          ? 'Cluster-wide operations overview across hosts, tenants, virtual machines and billing.'
          : `${user?.tenant?.name || 'Your tenant'} workspace — your VMs, resource usage and charges.`
      }
      actions={
        <>
          <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
          <LinkButton to="/vms?create=1" icon={<Plus className="h-4 w-4" />}>
            New VM
          </LinkButton>
        </>
      }
    />
  );

  if (initialLoading) {
    return (
      <div>
        {header}
        <LoadingBlock label="Loading dashboard overview…" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div>
        {header}
        <ErrorBanner message={error} onRetry={reload} />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div>
      {header}
      {error ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-5" /> : null}
      {data.role === 'admin' ? <AdminDashboard data={data} /> : <TenantDashboard data={data} />}
    </div>
  );
}
