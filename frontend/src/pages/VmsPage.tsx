import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CirclePlay,
  CircleStop,
  Cpu,
  Info,
  MemoryStick,
  Plus,
  RefreshCw,
  Search,
  Server,
  SlidersHorizontal,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime } from '../lib/format';
import { policyLabel, VM_STATUS_CLASSES } from '../lib/events';
import type {
  Availability,
  OsImage,
  SettingsResponse,
  Tenant,
  VM,
  VmListResponse,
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
  Pagination,
} from '../components/ui';

interface VmsPageData {
  list: VmListResponse;
  availability: Availability;
  osImages: OsImage[];
  limits: SettingsResponse['system']['vmLimits'];
  policy: string;
  tenants: Tenant[];
  hosts: Array<{ id: string; name: string; status: string }>;
}

const PAGE_SIZE = 10;

export function VmsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const navigate = useNavigate();
  const { success, error: toastError } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [tenantFilter, setTenantFilter] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(searchParams.get('create') === '1');
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    tenantId: '',
    vcpu: '2',
    ramGB: '4',
    osImage: '',
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (searchParams.get('create') === '1') setCreateOpen(true);
  }, [searchParams]);

  const { data, loading, error, initialLoading, reload } = useApiData<VmsPageData>(async () => {
    const vmParams: Record<string, string | number> = { page, limit: PAGE_SIZE };
    if (status) vmParams.status = status;
    if (search) vmParams.search = search;
    if (isAdmin && tenantFilter) vmParams.tenant = tenantFilter;

    const [listRes, availabilityRes, settingsRes] = await Promise.all([
      api.get<VmListResponse>('/api/vms', { params: vmParams }),
      api.get<Availability>('/api/hosts/availability'),
      api.get<SettingsResponse>('/api/settings'),
    ]);

    let tenants: Tenant[] = [];
    let hosts: Array<{ id: string; name: string; status: string }> = [];
    if (isAdmin) {
      const [tenantsRes, hostsRes] = await Promise.all([
        api.get<{ items: Tenant[] }>('/api/tenants'),
        api.get<{ items: Array<{ id: string; name: string; status: string }> }>('/api/hosts'),
      ]);
      tenants = tenantsRes.data.items;
      hosts = hostsRes.data.items.map((h) => ({ id: h.id, name: h.name, status: h.status }));
    }

    return {
      list: listRes.data,
      availability: availabilityRes.data,
      osImages: settingsRes.data.system.osImages,
      limits: settingsRes.data.system.vmLimits,
      policy: settingsRes.data.allocationPolicy,
      tenants,
      hosts,
    };
  }, [page, status, search, tenantFilter, isAdmin]);

  const closeCreate = () => {
    setCreateOpen(false);
    setFormError(null);
    if (searchParams.get('create') === '1') {
      const next = new URLSearchParams(searchParams);
      next.delete('create');
      setSearchParams(next, { replace: true });
    }
  };

  const openCreate = () => {
    setFormError(null);
    setForm({
      name: '',
      tenantId: isAdmin ? data?.tenants[0]?.id || '' : '',
      vcpu: '2',
      ramGB: '4',
      osImage: data?.osImages[0]?.id || '',
    });
    setCreateOpen(true);
  };

  const limits = data?.limits || { minVcpu: 1, maxVcpu: 24, minRamGB: 0.5, maxRamGB: 32 };
  const osImages = data?.osImages || [];
  const defaultOsImage = osImages[0]?.id || 'ubuntu-24.04';

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const name = form.name.trim();
    const vcpu = Number(form.vcpu);
    const ramGB = Number(form.ramGB);
    const osImage = form.osImage || defaultOsImage;

    if (name.length < 1 || name.length > 80) {
      setFormError('VM name must be between 1 and 80 characters.');
      return;
    }
    if (!Number.isInteger(vcpu) || vcpu < limits.minVcpu || vcpu > limits.maxVcpu) {
      setFormError(`vCPU must be a whole number between ${limits.minVcpu} and ${limits.maxVcpu}.`);
      return;
    }
    if (!Number.isFinite(ramGB) || ramGB < limits.minRamGB || ramGB > limits.maxRamGB) {
      setFormError(`RAM must be between ${limits.minRamGB} and ${limits.maxRamGB} GB.`);
      return;
    }
    if (isAdmin && !form.tenantId) {
      setFormError('Select the tenant that will own this VM.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { name, vcpu, ramGB, osImage };
      if (isAdmin) payload.tenantId = form.tenantId;
      const res = await api.post<{ vm: VM }>('/api/vms', payload);
      success('Virtual machine created', `${res.data.vm.name} is Running on ${res.data.vm.host?.name || res.data.vm.host?.id || 'a host'}.`);
      closeCreate();
      navigate(`/vms/${encodeURIComponent(res.data.vm.id)}`);
    } catch (err) {
      const message = getErrorMessage(err);
      setFormError(message);
      toastError('VM allocation failed', message);
    } finally {
      setSubmitting(false);
    }
  };

  const quickAction = async (vm: VM, action: 'start' | 'stop') => {
    setRowBusy(vm.id);
    try {
      await api.patch(`/api/vms/${encodeURIComponent(vm.id)}`, { action });
      success(
        action === 'start' ? `${vm.name} started` : `${vm.name} stopped`,
        action === 'start'
          ? 'Resources reserved on its host or the best available alternative.'
          : 'CPU and RAM released; the host assignment is retained.'
      );
      reload();
    } catch (err) {
      toastError(action === 'start' ? 'Could not start VM' : 'Could not stop VM', getErrorMessage(err));
    } finally {
      setRowBusy(null);
    }
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setStatus('');
    setTenantFilter('');
    setPage(1);
  };

  const hasFilters = Boolean(search || status || tenantFilter);
  const list = data?.list;
  const selectedOs = osImages.find((image) => image.id === (form.osImage || defaultOsImage));

  return (
    <div>
      <PageHeader
        title="Virtual Machines"
        subtitle={
          isAdmin
            ? 'Provision, monitor and control VMs across the four-host cluster.'
            : 'Provision and control virtual machines owned by your tenant.'
        }
        actions={
          <>
            <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            <Button onClick={openCreate} icon={<Plus className="h-4 w-4" />}>
              New VM
            </Button>
          </>
        }
      />

      {error && data ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-5" /> : null}

      <Card className="mb-5 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by VM name or ID…"
              aria-label="Search virtual machines"
              className="input pl-9"
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
              className="input sm:w-40"
            >
              <option value="">All statuses</option>
              <option value="running">Running</option>
              <option value="stopped">Stopped</option>
              <option value="terminated">Terminated</option>
            </select>
            {isAdmin ? (
              <select
                value={tenantFilter}
                onChange={(e) => {
                  setTenantFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by tenant"
                className="input sm:w-52"
              >
                <option value="">All tenants</option>
                {(data?.tenants || []).map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.name}
                  </option>
                ))}
              </select>
            ) : null}
            {hasFilters ? (
              <Button variant="ghost" onClick={resetFilters} icon={<SlidersHorizontal className="h-4 w-4" />}>
                Clear
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {initialLoading ? (
        <Card>
          <LoadingBlock label="Loading virtual machines…" />
        </Card>
      ) : error && !data ? (
        <ErrorBanner message={error} onRetry={reload} />
      ) : (
        <Card className="overflow-hidden">
          {list && list.items.length ? (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                  <thead className="bg-slate-50/70 dark:bg-slate-800/40">
                    <tr>
                      <th className="table-th">Virtual machine</th>
                      {isAdmin ? <th className="table-th">Tenant</th> : null}
                      <th className="table-th">Host</th>
                      <th className="table-th">Spec</th>
                      <th className="table-th">OS</th>
                      <th className="table-th">Status</th>
                      <th className="table-th">Created</th>
                      <th className="table-th text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {list.items.map((vm) => (
                      <tr key={vm.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="table-td">
                          <Link
                            to={`/vms/${encodeURIComponent(vm.id)}`}
                            className="font-semibold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
                          >
                            {vm.name}
                          </Link>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-400">{vm.id}</p>
                        </td>
                        {isAdmin ? (
                          <td className="table-td">
                            <span className="font-medium text-slate-700 dark:text-slate-200">{vm.tenant?.name || '—'}</span>
                            {vm.tenant?.email ? <p className="text-xs text-slate-400">{vm.tenant.email}</p> : null}
                          </td>
                        ) : null}
                        <td className="table-td">
                          {vm.status === 'terminated' || !vm.host ? (
                            <span className="text-slate-400">Unassigned</span>
                          ) : (
                            <>
                              <span className="font-medium text-slate-700 dark:text-slate-200">{vm.host.name || vm.host.id}</span>
                              <p className="text-xs text-slate-400">{vm.host.id}</p>
                            </>
                          )}
                        </td>
                        <td className="table-td">
                          <span className="inline-flex items-center gap-1 font-medium text-slate-800 dark:text-slate-100">
                            <Cpu className="h-3.5 w-3.5 text-slate-400" /> {vm.vcpu} vCPU
                          </span>
                          <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                            <MemoryStick className="h-3.5 w-3.5" /> {vm.ramGB} GB RAM
                          </p>
                        </td>
                        <td className="table-td">
                          <span className="text-slate-700 dark:text-slate-200">{vm.osImageName}</span>
                          {vm.autoScalingGroup ? (
                            <p className="mt-0.5">
                              <Badge className="bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/20">
                                Auto-scaled
                              </Badge>
                            </p>
                          ) : null}
                        </td>
                        <td className="table-td">
                          <Badge className={VM_STATUS_CLASSES[vm.status]}>{vm.status}</Badge>
                        </td>
                        <td className="table-td text-xs text-slate-500 dark:text-slate-400">{formatDateTime(vm.createdAt)}</td>
                        <td className="table-td">
                          <div className="flex items-center justify-end gap-1.5">
                            {vm.status === 'stopped' ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={rowBusy === vm.id}
                                onClick={() => quickAction(vm, 'start')}
                                icon={<CirclePlay className="h-3.5 w-3.5" />}
                              >
                                Start
                              </Button>
                            ) : null}
                            {vm.status === 'running' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                loading={rowBusy === vm.id}
                                onClick={() => quickAction(vm, 'stop')}
                                icon={<CircleStop className="h-3.5 w-3.5" />}
                              >
                                Stop
                              </Button>
                            ) : null}
                            <Link
                              to={`/vms/${encodeURIComponent(vm.id)}`}
                              className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/10"
                            >
                              Details
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={list.page} pages={list.pages} total={list.total} onChange={setPage} />
            </>
          ) : (
            <EmptyState
              icon={<Server className="h-5 w-5" />}
              title={hasFilters ? 'No VMs match these filters' : 'No virtual machines yet'}
              description={
                hasFilters
                  ? 'Try a different status, tenant or search term.'
                  : isAdmin
                    ? 'Provision the first VM to start using cluster capacity and accruing billing.'
                    : 'Create your first virtual machine to start running workloads.'
              }
              action={
                hasFilters ? (
                  <Button variant="outline" onClick={resetFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <Button onClick={openCreate} icon={<Plus className="h-4 w-4" />}>
                    Create VM
                  </Button>
                )
              }
            />
          )}
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => (submitting ? undefined : closeCreate())}
        title="Provision a virtual machine"
        description="The VM starts in Running state on the host chosen by the active allocation policy."
        size="lg"
      >
        <form onSubmit={handleCreate} className="space-y-5">
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 dark:border-indigo-500/20 dark:bg-indigo-500/5">
            <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span className="inline-flex items-center gap-2 font-medium text-indigo-900 dark:text-indigo-200">
                <Info className="h-4 w-4" />
                Active policy: {policyLabel(data?.policy || 'best-fit')}
              </span>
              {data ? (
                <span className="text-xs text-indigo-700 dark:text-indigo-300">
                  Free now: {data.availability.availableVcpu} vCPU · {data.availability.availableRamGB} GB RAM · largest host pool{' '}
                  {data.availability.largestFreeVcpu} vCPU / {data.availability.largestFreeRamGB} GB
                </span>
              ) : null}
            </div>
          </div>

          {formError ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              {formError}
            </div>
          ) : null}

          <div>
            <label htmlFor="vm-name" className="label">
              VM name
            </label>
            <input
              id="vm-name"
              className="input"
              placeholder="e.g. web-app-01"
              maxLength={80}
              required
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            />
          </div>

          {isAdmin ? (
            <div>
              <label htmlFor="vm-tenant" className="label">
                Owning tenant
              </label>
              {data && data.tenants.length ? (
                <select
                  id="vm-tenant"
                  className="input"
                  required
                  value={form.tenantId || data.tenants[0]?.id || ''}
                  onChange={(e) => setForm((prev) => ({ ...prev, tenantId: e.target.value }))}
                >
                  {data.tenants.map((tenant) => (
                    <option key={tenant.id} value={tenant.id}>
                      {tenant.name} ({tenant.email})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  No tenants exist yet. Create a tenant before provisioning a VM.{' '}
                  <Link to="/tenants" onClick={closeCreate} className="font-semibold underline">
                    Go to Tenants
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              Owner: <span className="font-semibold text-slate-900 dark:text-slate-100">{user?.tenant?.name}</span> (your tenant)
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="vm-vcpu" className="label">
                vCPU
              </label>
              <input
                id="vm-vcpu"
                type="number"
                className="input"
                min={limits.minVcpu}
                max={limits.maxVcpu}
                step={1}
                required
                value={form.vcpu}
                onChange={(e) => setForm((prev) => ({ ...prev, vcpu: e.target.value }))}
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Whole number, {limits.minVcpu}–{limits.maxVcpu}. Billed at ₹3 per vCPU-hour.
              </p>
            </div>
            <div>
              <label htmlFor="vm-ram" className="label">
                RAM (GB)
              </label>
              <input
                id="vm-ram"
                type="number"
                className="input"
                min={limits.minRamGB}
                max={limits.maxRamGB}
                step={0.5}
                required
                value={form.ramGB}
                onChange={(e) => setForm((prev) => ({ ...prev, ramGB: e.target.value }))}
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {limits.minRamGB}–{limits.maxRamGB} GB, no RAM overcommit. Billed at ₹0.50 per GB-hour.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="vm-os" className="label">
              Operating system image
            </label>
            <select
              id="vm-os"
              className="input"
              value={form.osImage || defaultOsImage}
              onChange={(e) => setForm((prev) => ({ ...prev, osImage: e.target.value }))}
            >
              {osImages.map((image) => (
                <option key={image.id} value={image.id}>
                  {image.name} · {image.family}
                </option>
              ))}
            </select>
            {selectedOs ? (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Image ID: <span className="font-mono">{selectedOs.id}</span>
              </p>
            ) : null}
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Estimated cost while Running</p>
            <p className="mt-1.5 text-lg font-bold text-slate-900 dark:text-white">
              ₹{((Number(form.vcpu) || 0) * 3 + (Number(form.ramGB) || 0) * 0.5).toFixed(2)}
              <span className="text-sm font-normal text-slate-500 dark:text-slate-400"> / hour</span>
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {Number(form.vcpu) || 0} vCPU × ₹3 + {Number(form.ramGB) || 0} GB × ₹0.50. Billing only accrues while the VM is Running, from persisted lifecycle timestamps.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={closeCreate} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} disabled={isAdmin && (!data || data.tenants.length === 0)} icon={<Plus className="h-4 w-4" />}>
              Create &amp; start VM
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
