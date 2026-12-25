import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Building2,
  Cpu,
  CreditCard,
  Download,
  MemoryStick,
  RefreshCw,
  Server,
} from 'lucide-react';
import { api, downloadTenantBillCsv, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime, formatINR, formatPeriod } from '../lib/format';
import { VM_STATUS_CLASSES } from '../lib/events';
import type { TenantDetail } from '../types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  StatCard,
} from '../components/ui';

export function TenantDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { success, error: toastError } = useToast();
  const [downloading, setDownloading] = useState(false);

  const { data, loading, error, initialLoading, reload } = useApiData<TenantDetail>(
    async () => (await api.get<TenantDetail>(`/api/tenants/${encodeURIComponent(id)}`)).data,
    [id]
  );

  const downloadCsv = async () => {
    if (!data) return;
    setDownloading(true);
    try {
      await downloadTenantBillCsv(data.tenant.id, `nimbuslab-bill-${data.tenant.name}.csv`);
      success('CSV downloaded', 'The itemized bill includes every VM and billing period.');
    } catch (err) {
      toastError('Could not download CSV', getErrorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  const backLink = isAdmin ? (
    <Link
      to="/tenants"
      className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
    >
      <ArrowLeft className="h-4 w-4" /> All tenants
    </Link>
  ) : (
    <Link
      to="/"
      className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
    >
      <ArrowLeft className="h-4 w-4" /> Overview
    </Link>
  );

  if (initialLoading) {
    return (
      <div>
        {backLink}
        <LoadingBlock label="Loading tenant…" />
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
          <EmptyState title="Tenant not found" description="The requested tenant does not exist." />
        </Card>
      </div>
    );
  }

  const { tenant, vms, consumption, billSummary } = data;
  const vmsByStatus = consumption.vms || { total: vms.length, running: 0, stopped: 0, terminated: 0 };

  return (
    <div>
      {backLink}
      <PageHeader
        title={tenant.name}
        subtitle={`${tenant.email} · tenant since ${formatDateTime(tenant.createdAt)}`}
        actions={
          <>
            <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            <Button onClick={downloadCsv} loading={downloading} icon={<Download className="h-4 w-4" />}>
              Download bill CSV
            </Button>
          </>
        }
      />

      {error ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-5" /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Virtual machines"
          value={vmsByStatus.total}
          hint={`${vmsByStatus.running} running · ${vmsByStatus.stopped} stopped · ${vmsByStatus.terminated} terminated`}
          icon={<Server className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="vCPU on Running VMs"
          value={consumption.usedVcpu}
          hint="Stopped VMs release CPU and RAM"
          icon={<Cpu className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label="RAM on Running VMs"
          value={`${consumption.usedRamGB} GB`}
          hint="No RAM overcommit on any host"
          icon={<MemoryStick className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label={`Charges · ${formatPeriod(billSummary.period)}`}
          value={formatINR(consumption.currentMonthCharges)}
          hint={`${formatINR(consumption.allTimeCharges)} all-time`}
          icon={<CreditCard className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Tenant profile</h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Identity and ownership details.</p>
            </div>
          </div>
          <dl className="mt-5 space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">Name</dt>
              <dd className="text-right font-medium text-slate-900 dark:text-slate-100">{tenant.name}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">Email</dt>
              <dd className="break-all text-right font-medium text-slate-900 dark:text-slate-100">{tenant.email}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">Tenant ID</dt>
              <dd className="font-mono text-xs text-slate-700 dark:text-slate-300">{tenant.id}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">Created</dt>
              <dd className="text-right font-medium text-slate-900 dark:text-slate-100">{formatDateTime(tenant.createdAt)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500 dark:text-slate-400">All-time charges</dt>
              <dd className="font-semibold text-emerald-600 dark:text-emerald-400">{formatINR(consumption.allTimeCharges)}</dd>
            </div>
          </dl>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              to={isAdmin ? `/vms?tenant=${tenant.id}` : '/vms'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Server className="h-3.5 w-3.5" /> View VMs
            </Link>
            <Link
              to={isAdmin ? `/events?tenant=${tenant.id}` : '/events'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Activity className="h-3.5 w-3.5" /> Audit events
            </Link>
            <Link
              to={isAdmin ? `/billing?tenant=${tenant.id}` : '/billing'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <CreditCard className="h-3.5 w-3.5" /> Full bill
            </Link>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Billing summary</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Derived from persisted lifecycle events · {billSummary.currency}
          </p>
          <div className="mt-5 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Current month · {formatPeriod(billSummary.period)}
            </p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{formatINR(billSummary.currentMonth.totalAmount)}</p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {billSummary.currentMonth.runningHours.toFixed(2)} running hours across all VMs
            </p>
          </div>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Current month CPU charges</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">{formatINR(billSummary.currentMonth.cpuCharges)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Current month RAM charges</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">{formatINR(billSummary.currentMonth.ramCharges)}</dd>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <dt className="text-slate-500 dark:text-slate-400">All-time total</dt>
              <dd className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(billSummary.allTime.totalAmount)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">All-time running hours</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">{billSummary.allTime.runningHours.toFixed(2)} h</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
            Rates: {formatINR(billSummary.rates.cpuRatePerVcpuHour)} / vCPU-hour · {formatINR(billSummary.rates.ramRatePerGBHour)} / GB-hour. Stopped
            gaps are excluded and migrations never reset billing.
          </p>
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Consumption by state</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">All VMs ever created for this tenant.</p>
          <div className="mt-5 space-y-3">
            {[
              { label: 'Running', value: vmsByStatus.running, tone: 'bg-emerald-500' },
              { label: 'Stopped', value: vmsByStatus.stopped, tone: 'bg-amber-500' },
              { label: 'Terminated', value: vmsByStatus.terminated, tone: 'bg-slate-400' },
            ].map((row) => {
              const pct = vmsByStatus.total ? (row.value / vmsByStatus.total) * 100 : 0;
              return (
                <div key={row.label}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="text-slate-600 dark:text-slate-300">{row.label}</span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">{row.value}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className={`h-full rounded-full ${row.tone}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Running VMs consume vCPU and RAM and accrue charges. Stopped VMs keep their host assignment without consuming resources. Terminated VMs are
            permanent and keep their audit history.
          </p>
        </Card>
      </div>

      <Card className="mt-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Virtual machines</h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">All VMs owned by {tenant.name}.</p>
          </div>
          <Badge>{vms.length} total</Badge>
        </div>
        {vms.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-slate-50/70 dark:bg-slate-800/40">
                <tr>
                  <th className="table-th">VM</th>
                  <th className="table-th">Host</th>
                  <th className="table-th">Spec</th>
                  <th className="table-th">OS</th>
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
                      <p className="font-mono text-[11px] text-slate-400">{vm.id}</p>
                    </td>
                    <td className="table-td">
                      {vm.status === 'terminated' || !vm.host ? (
                        <span className="text-slate-400">Unassigned</span>
                      ) : (
                        <>
                          <span className="font-medium text-slate-800 dark:text-slate-100">{vm.host.name || vm.host.id}</span>
                          <p className="text-xs text-slate-400">{vm.host.id}</p>
                        </>
                      )}
                    </td>
                    <td className="table-td">
                      {vm.vcpu} vCPU · {vm.ramGB} GB
                    </td>
                    <td className="table-td">{vm.osImageName}</td>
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
            icon={<Server className="h-5 w-5" />}
            title="No virtual machines"
            description={`${tenant.name} has not provisioned any VMs yet.`}
            action={
              isAdmin ? (
                <Link to="/vms?create=1" className="text-sm font-semibold text-indigo-600 hover:text-indigo-700">
                  Create a VM
                </Link>
              ) : undefined
            }
          />
        )}
      </Card>
    </div>
  );
}
