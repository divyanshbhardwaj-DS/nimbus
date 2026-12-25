import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  IndianRupee,
  RefreshCw,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, downloadTenantBillCsv, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatHours, formatINR, formatNumber, formatPeriod } from '../lib/format';
import { VM_STATUS_CLASSES } from '../lib/events';
import type { Tenant, TenantBill } from '../types';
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

const TOOLTIP_STYLE = {
  backgroundColor: '#0f172a',
  border: 'none',
  borderRadius: 10,
  color: '#f8fafc',
  fontSize: 12,
  padding: '8px 12px',
};

export function BillingPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { success, error: toastError } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedTenantId, setSelectedTenantId] = useState(searchParams.get('tenant') || '');
  const [downloading, setDownloading] = useState(false);

  const tenantsQuery = useApiData<Tenant[]>(
    async () => {
      if (!isAdmin) return [];
      return (await api.get<{ items: Tenant[] }>('/api/tenants')).data.items;
    },
    [isAdmin]
  );

  const tenants = tenantsQuery.data || [];

  useEffect(() => {
    if (!isAdmin || !tenantsQuery.data) return;
    const exists = tenants.some((tenant) => tenant.id === selectedTenantId);
    if (!exists) {
      const next = tenants[0]?.id || '';
      setSelectedTenantId(next);
      const params = new URLSearchParams(searchParams);
      if (next) params.set('tenant', next);
      else params.delete('tenant');
      setSearchParams(params, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, tenantsQuery.data, selectedTenantId]);

  const effectiveTenantId = isAdmin ? selectedTenantId : user?.tenant?.id || '';

  const billQuery = useApiData<TenantBill | null>(
    async () => {
      if (!effectiveTenantId) return null;
      return (await api.get<TenantBill>(`/api/tenants/${encodeURIComponent(effectiveTenantId)}/bill`)).data;
    },
    [effectiveTenantId]
  );

  const bill = billQuery.data;
  const activeTenant = tenants.find((t) => t.id === effectiveTenantId);
  const tenantName = bill?.tenant.name || activeTenant?.name || user?.tenant?.name || 'Tenant';

  const selectTenant = (id: string) => {
    setSelectedTenantId(id);
    const params = new URLSearchParams(searchParams);
    if (id) params.set('tenant', id);
    else params.delete('tenant');
    setSearchParams(params, { replace: true });
  };

  const handleDownload = async () => {
    if (!effectiveTenantId) return;
    setDownloading(true);
    try {
      await downloadTenantBillCsv(effectiveTenantId, `nimbuslab-bill-${tenantName}.csv`);
      success('CSV report downloaded', 'The file contains per-VM billing records and an all-time total row.');
    } catch (err) {
      toastError('Could not download CSV', getErrorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  const loading = billQuery.initialLoading || (isAdmin && tenantsQuery.initialLoading);
  const error = billQuery.error || tenantsQuery.error;
  const reloadAll = () => {
    if (isAdmin) tenantsQuery.reload();
    billQuery.reload();
  };

  const historyAsc = bill ? [...bill.history].reverse() : [];
  const chartData = historyAsc.map((entry) => ({
    period: formatPeriod(entry.period),
    Total: entry.totalAmount,
    CPU: entry.cpuCharges,
    RAM: entry.ramCharges,
  }));

  const totalVms = bill?.vms.length || 0;
  const activeVms = bill?.vms.filter((vm) => vm.status !== 'terminated').length || 0;

  return (
    <div>
      <PageHeader
        title="Billing & Reports"
        subtitle="Event-derived charges: ₹3 per vCPU-hour and ₹0.50 per GB-hour, accrued only while a VM is Running."
        actions={
          <>
            <Button variant="outline" onClick={reloadAll} loading={billQuery.loading || tenantsQuery.loading} icon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            <Button onClick={handleDownload} loading={downloading} disabled={!bill} icon={<Download className="h-4 w-4" />}>
              Download CSV
            </Button>
          </>
        }
      />

      {isAdmin ? (
        <Card className="mb-5 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label htmlFor="billing-tenant" className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">
              <Building2 className="h-4 w-4 text-slate-400" /> Tenant
            </label>
            {tenantsQuery.initialLoading ? (
              <span className="text-sm text-slate-500">Loading tenants…</span>
            ) : tenants.length ? (
              <select
                id="billing-tenant"
                className="input sm:max-w-md"
                value={tenants.some((t) => t.id === selectedTenantId) ? selectedTenantId : tenants[0]?.id || ''}
                onChange={(e) => selectTenant(e.target.value)}
              >
                {tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.name} · {tenant.email}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm text-slate-500 dark:text-slate-400">
                No tenants exist yet.{' '}
                <Link to="/tenants" className="font-semibold text-indigo-600 hover:text-indigo-700">
                  Create a tenant
                </Link>{' '}
                to generate bills.
              </span>
            )}
          </div>
        </Card>
      ) : (
        <Card className="mb-5 flex flex-wrap items-center justify-between gap-2 p-4">
          <div className="flex items-center gap-2 text-sm">
            <Building2 className="h-4 w-4 text-slate-400" />
            <span className="text-slate-500 dark:text-slate-400">Billing account:</span>
            <span className="font-semibold text-slate-900 dark:text-white">{user?.tenant?.name}</span>
          </div>
          <Badge className="bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20">
            Tenant-scoped view
          </Badge>
        </Card>
      )}

      {error && bill ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reloadAll} className="mb-5" /> : null}

      {isAdmin && tenantsQuery.data && tenants.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CreditCard className="h-5 w-5" />}
            title="No tenants to bill"
            description="Billing records are computed per tenant from their VMs' persisted lifecycle events. Create a tenant and provision a VM to see charges."
            action={
              <Link
                to="/tenants"
                className="inline-flex h-10 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700"
              >
                Go to Tenants
              </Link>
            }
          />
        </Card>
      ) : loading ? (
        <Card>
          <LoadingBlock label="Computing bill from lifecycle events…" />
        </Card>
      ) : error && !bill ? (
        <ErrorBanner message={error} onRetry={reloadAll} />
      ) : !bill || !effectiveTenantId ? (
        <Card>
          <EmptyState
            icon={<FileSpreadsheet className="h-5 w-5" />}
            title="Select a tenant"
            description="Choose a tenant above to view their event-derived bill."
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label={`Current month · ${formatPeriod(bill.period)}`}
              value={formatINR(bill.currentMonth.totalAmount)}
              hint={`${formatHours(bill.currentMonth.runningHours)} running time`}
              icon={<IndianRupee className="h-5 w-5" />}
              tone="indigo"
            />
            <StatCard
              label="All-time charges"
              value={formatINR(bill.allTime.totalAmount)}
              hint={`${formatHours(bill.allTime.runningHours)} total running time`}
              icon={<CreditCard className="h-5 w-5" />}
              tone="emerald"
            />
            <StatCard
              label="Current month breakdown"
              value={`${formatINR(bill.currentMonth.cpuCharges)} + ${formatINR(bill.currentMonth.ramCharges)}`}
              hint="CPU charges + RAM charges"
              icon={<BarChart3 className="h-5 w-5" />}
              tone="sky"
            />
            <StatCard
              label="VMs on this bill"
              value={totalVms}
              hint={`${activeVms} active (running or stopped) · ${totalVms - activeVms} terminated`}
              icon={<Clock className="h-5 w-5" />}
              tone="amber"
            />
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
            <Card className="p-5 xl:col-span-2">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">Monthly billing history</h2>
                  <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                    Running intervals split at UTC month boundaries. Only periods with Running time appear.
                  </p>
                </div>
                <Badge>{bill.currency}</Badge>
              </div>
              {chartData.length ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: -4, bottom: 0 }} barGap={2}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="period" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(value) => `₹${formatNumber(Number(value))}`}
                      />
                      <Tooltip
                        contentStyle={TOOLTIP_STYLE}
                        cursor={{ fill: 'rgba(99, 102, 241, 0.06)' }}
                        formatter={(value) => formatINR(Number(value))}
                      />
                      <Bar dataKey="CPU" stackId="charges" fill="#6366f1" radius={[0, 0, 0, 0]} maxBarSize={54} />
                      <Bar dataKey="RAM" stackId="charges" fill="#22c55e" radius={[6, 6, 0, 0]} maxBarSize={54} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState
                  icon={<BarChart3 className="h-5 w-5" />}
                  title="No billable periods yet"
                  description="Charges appear once a VM is Running. Create a VM or start a stopped one."
                />
              )}
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" /> CPU charges
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> RAM charges
                </span>
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Rates &amp; rules</h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">CPU rate</dt>
                  <dd className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(bill.rates.cpuRatePerVcpuHour)} / vCPU-hour</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">RAM rate</dt>
                  <dd className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(bill.rates.ramRatePerGBHour)} / GB-hour</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Currency</dt>
                  <dd className="font-semibold text-slate-900 dark:text-slate-100">INR (₹)</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Bill generated</dt>
                  <dd className="font-medium text-slate-900 dark:text-slate-100">{formatPeriod(bill.period)}</dd>
                </div>
              </dl>
              <ul className="mt-5 space-y-2 border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <li>• New VMs are created in Running state; billing starts at the VM_CREATED timestamp.</li>
                <li>• Stopping a VM ends its interval at VM_STOPPED; stopped time is never billed.</li>
                <li>• Starting opens a new interval at VM_STARTED; terminating closes it permanently.</li>
                <li>• Live migration is ignored by billing and never resets accrued time.</li>
                <li>• Figures are derived from persisted EventLog timestamps, not client-supplied durations.</li>
              </ul>
              <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                Tenant: <span className="font-semibold">{bill.tenant.name}</span> · {bill.tenant.email}
              </p>
            </Card>
          </div>

          <Card className="mt-6 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Per-VM summary</h2>
                <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                  All-time totals with current-month charges for each VM owned by {bill.tenant.name}.
                </p>
              </div>
              <Badge>{bill.vms.length} VM(s)</Badge>
            </div>
            {bill.vms.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                  <thead className="bg-slate-50/70 dark:bg-slate-800/40">
                    <tr>
                      <th className="table-th">VM</th>
                      <th className="table-th">Status</th>
                      <th className="table-th">Spec</th>
                      <th className="table-th text-right">Running hours</th>
                      <th className="table-th text-right">CPU charges</th>
                      <th className="table-th text-right">RAM charges</th>
                      <th className="table-th text-right">All-time total</th>
                      <th className="table-th text-right">This month</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {bill.vms.map((vm) => (
                      <tr key={vm.vmId} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="table-td">
                          <Link to={`/vms/${encodeURIComponent(vm.vmId)}`} className="font-semibold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400">
                            {vm.name}
                          </Link>
                          <p className="font-mono text-[11px] text-slate-400">{vm.vmId}</p>
                        </td>
                        <td className="table-td">
                          <Badge className={VM_STATUS_CLASSES[vm.status]}>{vm.status}</Badge>
                        </td>
                        <td className="table-td text-xs text-slate-500 dark:text-slate-400">
                          {vm.vcpu} vCPU · {vm.ramGB} GB
                          <p>{vm.runningPeriods.length} running interval(s)</p>
                        </td>
                        <td className="table-td text-right font-medium">{formatHours(vm.runningHours)}</td>
                        <td className="table-td text-right">{formatINR(vm.cpuCharges)}</td>
                        <td className="table-td text-right">{formatINR(vm.ramCharges)}</td>
                        <td className="table-td text-right font-semibold text-slate-900 dark:text-white">{formatINR(vm.totalAmount)}</td>
                        <td className="table-td text-right font-semibold text-indigo-600 dark:text-indigo-400">{formatINR(vm.currentMonthTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50/70 dark:bg-slate-800/40">
                    <tr>
                      <td className="px-4 py-3 text-sm font-semibold text-slate-900 dark:text-white" colSpan={3}>
                        All-time total
                      </td>
                      <td className="px-4 py-3 text-right text-sm font-semibold text-slate-900 dark:text-white">{formatHours(bill.allTime.runningHours)}</td>
                      <td className="px-4 py-3 text-right text-sm font-semibold text-slate-900 dark:text-white">{formatINR(bill.allTime.cpuCharges)}</td>
                      <td className="px-4 py-3 text-right text-sm font-semibold text-slate-900 dark:text-white">{formatINR(bill.allTime.ramCharges)}</td>
                      <td className="px-4 py-3 text-right text-sm font-bold text-slate-900 dark:text-white">{formatINR(bill.allTime.totalAmount)}</td>
                      <td className="px-4 py-3 text-right text-sm font-bold text-indigo-600 dark:text-indigo-400">{formatINR(bill.currentMonth.totalAmount)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={<CreditCard className="h-5 w-5" />}
                title="No VMs on this bill"
                description={`${bill.tenant.name} has no virtual machines yet, so there is nothing to charge.`}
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

          <Card className="mt-6 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Persisted billing records</h2>
                <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                  Idempotent per-VM, per-month (UTC) snapshots stored in the BillingRecord collection.
                </p>
              </div>
              <Badge>{bill.records.length} record(s)</Badge>
            </div>
            {bill.records.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                  <thead className="bg-slate-50/70 dark:bg-slate-800/40">
                    <tr>
                      <th className="table-th">Period (UTC)</th>
                      <th className="table-th">VM</th>
                      <th className="table-th text-right">Running hours</th>
                      <th className="table-th text-right">CPU usage (vCPU-h)</th>
                      <th className="table-th text-right">RAM usage (GB-h)</th>
                      <th className="table-th text-right">CPU charges</th>
                      <th className="table-th text-right">RAM charges</th>
                      <th className="table-th text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {bill.records.map((record, index) => (
                      <tr key={`${record.vmId}-${record.period}-${index}`} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="table-td font-medium text-slate-800 dark:text-slate-100">{record.period}</td>
                        <td className="table-td">
                          <span className="font-medium text-slate-800 dark:text-slate-100">{record.vmName}</span>
                          <p className="font-mono text-[11px] text-slate-400">{record.vmId}</p>
                        </td>
                        <td className="table-td text-right">{formatHours(record.runningHours)}</td>
                        <td className="table-td text-right">{formatNumber(record.cpuUsageHours, 2)}</td>
                        <td className="table-td text-right">{formatNumber(record.ramUsageHours, 2)}</td>
                        <td className="table-td text-right">{formatINR(record.cpuCharges)}</td>
                        <td className="table-td text-right">{formatINR(record.ramCharges)}</td>
                        <td className="table-td text-right font-semibold text-slate-900 dark:text-white">{formatINR(record.totalAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={<FileSpreadsheet className="h-5 w-5" />}
                title="No billing records yet"
                description="Records are persisted automatically whenever a bill is calculated and contain Running time only."
              />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
