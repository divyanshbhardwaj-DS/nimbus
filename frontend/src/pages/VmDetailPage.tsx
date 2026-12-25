import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CirclePlay,
  CircleStop,
  Clock,
  Cpu,
  HardDrive,
  IndianRupee,
  Info,
  MemoryStick,
  RefreshCw,
  Server,
  Trash2,
  UserRound,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime, formatINR } from '../lib/format';
import { VM_STATUS_CLASSES } from '../lib/events';
import type { EventLogItem, Host, VM } from '../types';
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
} from '../components/ui';
import { EventTimeline } from '../components/EventTimeline';

interface VmDetailData {
  vm: VM;
  events: EventLogItem[];
  hosts: Host[];
}

export function VmDetailPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { success, error: toastError } = useToast();

  const [actionBusy, setActionBusy] = useState<'start' | 'stop' | 'terminate' | 'migrate' | null>(null);
  const [terminateOpen, setTerminateOpen] = useState(false);
  const [destinationHostId, setDestinationHostId] = useState('');
  const [migrateError, setMigrateError] = useState<string | null>(null);

  const { data, loading, error, initialLoading, reload } = useApiData<VmDetailData>(async () => {
    const detailRes = await api.get<{ vm: VM; events: EventLogItem[] }>(`/api/vms/${encodeURIComponent(id)}`);
    let hosts: Host[] = [];
    if (isAdmin) {
      const hostsRes = await api.get<{ items: Host[] }>('/api/hosts');
      hosts = hostsRes.data.items;
    }
    return { vm: detailRes.data.vm, events: detailRes.data.events, hosts };
  }, [id, isAdmin]);

  const vm = data?.vm;
  const currentHostId = vm?.host?.id || '';
  const availableDestinations = (data?.hosts || []).filter(
    (host) => host.id !== currentHostId && host.status === 'online'
  );

  useEffect(() => {
    if (!availableDestinations.some((host) => host.id === destinationHostId)) {
      setDestinationHostId(availableDestinations[0]?.id || '');
    }
  }, [availableDestinations, destinationHostId]);

  const runAction = async (action: 'start' | 'stop') => {
    if (!vm) return;
    setActionBusy(action);
    try {
      const res = await api.patch<{ vm: VM }>(`/api/vms/${encodeURIComponent(vm.id)}`, { action });
      if (action === 'start') {
        success(
          `${vm.name} is running`,
          res.data.vm.host && res.data.vm.host.id !== currentHostId
            ? `Relocated to ${res.data.vm.host.name || res.data.vm.host.id} because the original host did not have room.`
            : `Resources reserved on ${res.data.vm.host?.name || res.data.vm.host?.id || 'its host'}.`
        );
      } else {
        success(`${vm.name} stopped`, 'CPU and RAM released to its host. The VM keeps its host assignment until restarted.');
      }
      reload();
    } catch (err) {
      toastError(action === 'start' ? 'Could not start VM' : 'Could not stop VM', getErrorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const terminate = async () => {
    if (!vm) return;
    setActionBusy('terminate');
    try {
      await api.delete(`/api/vms/${encodeURIComponent(vm.id)}`);
      success(`${vm.name} terminated`, 'Resources released permanently and billing stopped. This VM cannot be restarted.');
      setTerminateOpen(false);
      reload();
    } catch (err) {
      toastError('Could not terminate VM', getErrorMessage(err));
    } finally {
      setActionBusy(null);
    }
  };

  const migrate = async () => {
    if (!vm || !destinationHostId) return;
    setActionBusy('migrate');
    setMigrateError(null);
    try {
      const res = await api.post<{ vm: VM }>(`/api/vms/${encodeURIComponent(vm.id)}/migrate`, {
        destinationHostId,
      });
      const destName = res.data.vm.host?.name || res.data.vm.host?.id || destinationHostId;
      success(`${vm.name} migrated`, `Now running on ${destName}. Billing continues uninterrupted.`);
      reload();
    } catch (err) {
      const message = getErrorMessage(err);
      setMigrateError(message);
      toastError('Migration failed', message);
    } finally {
      setActionBusy(null);
    }
  };

  const backLink = (
    <Link
      to="/vms"
      className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
    >
      <ArrowLeft className="h-4 w-4" /> All virtual machines
    </Link>
  );

  if (initialLoading) {
    return (
      <div>
        {backLink}
        <LoadingBlock label="Loading virtual machine…" />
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

  if (!vm) {
    return (
      <div>
        {backLink}
        <Card>
          <EmptyState title="Virtual machine not found" description="It may have been removed or you may not have access." />
        </Card>
      </div>
    );
  }

  const terminated = vm.status === 'terminated';
  const stopped = vm.status === 'stopped';
  const running = vm.status === 'running';
  const host = vm.host;
  const hourlyCpu = vm.vcpu * 3;
  const hourlyRam = vm.ramGB * 0.5;
  const hourlyTotal = hourlyCpu + hourlyRam;
  const selectedDestination = availableDestinations.find((h) => h.id === destinationHostId);
  const destinationFits =
    selectedDestination && selectedDestination.freeVcpu >= vm.vcpu && selectedDestination.freeRamGB >= vm.ramGB;

  return (
    <div>
      {backLink}
      <PageHeader
        title={vm.name}
        subtitle={`${vm.id} · owned by ${vm.tenant?.name || 'tenant'}`}
        actions={
          <>
            <Badge className={`${VM_STATUS_CLASSES[vm.status]} px-3 py-1 text-sm`}>{vm.status}</Badge>
            <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            {running ? (
              <Button variant="secondary" loading={actionBusy === 'stop'} disabled={actionBusy !== null} onClick={() => runAction('stop')} icon={<CircleStop className="h-4 w-4" />}>
                Stop
              </Button>
            ) : null}
            {stopped ? (
              <Button loading={actionBusy === 'start'} disabled={actionBusy !== null} onClick={() => runAction('start')} icon={<CirclePlay className="h-4 w-4" />}>
                Start
              </Button>
            ) : null}
            {!terminated ? (
              <Button variant="danger" disabled={actionBusy !== null} onClick={() => setTerminateOpen(true)} icon={<Trash2 className="h-4 w-4" />}>
                Terminate
              </Button>
            ) : null}
          </>
        }
      />

      {error ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-5" /> : null}

      {terminated ? (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-100/70 p-4 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            This VM was terminated on {formatDateTime(vm.terminatedAt)}. Its resources were permanently released, its billing is final, and it
            can no longer be started, stopped or migrated. Its event history remains available below.
          </p>
        </div>
      ) : null}

      {stopped ? (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            This VM is stopped: it keeps its host assignment ({host?.name || host?.id || '—'}) but consumes no CPU or RAM and accrues no charges.
            Starting it tries the original host first and automatically relocates to another online host if it no longer fits.
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Specification &amp; placement</h2>
            <dl className="mt-5 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
              <div>
                <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <Cpu className="h-3.5 w-3.5" /> vCPU
                </dt>
                <dd className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">{vm.vcpu} vCPU</dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <MemoryStick className="h-3.5 w-3.5" /> Memory
                </dt>
                <dd className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">{vm.ramGB} GB RAM</dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <HardDrive className="h-3.5 w-3.5" /> Operating system
                </dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-white">{vm.osImageName}</dd>
                <dd className="font-mono text-xs text-slate-400">{vm.osImage}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <Server className="h-3.5 w-3.5" /> {terminated ? 'Previous host' : 'Host'}
                </dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-white">
                  {host ? (
                    terminated ? (
                      <span>{host.name || host.id}</span>
                    ) : (
                      <Link to={`/hosts/${host.id}`} className="hover:text-indigo-600 dark:hover:text-indigo-400">
                        {host.name || host.id}
                      </Link>
                    )
                  ) : (
                    <span className="text-slate-400">Unassigned</span>
                  )}
                </dd>
                {host ? <dd className="text-xs text-slate-400">{host.id}{host.status ? ` · ${host.status === 'online' ? 'Online' : 'Powered off'}` : ''}</dd> : null}
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <UserRound className="h-3.5 w-3.5" /> Tenant
                </dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-white">{vm.tenant?.name || '—'}</dd>
                {vm.tenant?.email ? <dd className="text-xs text-slate-400">{vm.tenant.email}</dd> : null}
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <Clock className="h-3.5 w-3.5" /> Lifecycle timestamps
                </dt>
                <dd className="mt-1 text-sm text-slate-700 dark:text-slate-300">Created {formatDateTime(vm.createdAt)}</dd>
                {vm.terminatedAt ? (
                  <dd className="text-sm text-rose-600 dark:text-rose-400">Terminated {formatDateTime(vm.terminatedAt)}</dd>
                ) : (
                  <dd className="text-xs text-slate-400">Updated {formatDateTime(vm.updatedAt)}</dd>
                )}
              </div>
            </dl>
            {vm.autoScalingGroup ? (
              <div className="mt-5 rounded-xl bg-violet-50 px-4 py-3 text-sm text-violet-800 dark:bg-violet-500/10 dark:text-violet-200">
                This VM was provisioned by an auto-scaling group and remains linked to it.
              </div>
            ) : null}
          </Card>

          {isAdmin ? (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                <ArrowRightLeft className="h-4 w-4 text-indigo-500" />
                Live migration
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Move this Running VM to another online host. Destination capacity is reserved atomically before the source host is released; if
                the destination is full, the VM and all accounting stay unchanged.
              </p>

              {!running ? (
                <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  Only <span className="font-medium">Running</span> VMs can be live-migrated. Current status: {vm.status}.
                </div>
              ) : (
                <>
                  {migrateError ? (
                    <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                      {migrateError}
                    </div>
                  ) : null}
                  {availableDestinations.length ? (
                    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                      <div className="min-w-0 flex-1">
                        <label htmlFor="migrate-destination" className="label">
                          Destination host
                        </label>
                        <select
                          id="migrate-destination"
                          className="input"
                          value={destinationHostId}
                          onChange={(e) => {
                            setDestinationHostId(e.target.value);
                            setMigrateError(null);
                          }}
                        >
                          {availableDestinations.map((dest) => (
                            <option key={dest.id} value={dest.id}>
                              {dest.name} ({dest.id}) — {dest.freeVcpu} vCPU / {dest.freeRamGB} GB free
                            </option>
                          ))}
                        </select>
                      </div>
                      <Button
                        onClick={migrate}
                        loading={actionBusy === 'migrate'}
                        disabled={!destinationHostId || actionBusy !== null}
                        icon={<ArrowRightLeft className="h-4 w-4" />}
                      >
                        Migrate VM
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                      No other online host is available as a migration destination.
                    </div>
                  )}

                  {selectedDestination ? (
                    <div className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                          {selectedDestination.name} capacity check
                        </p>
                        {destinationFits ? (
                          <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20">
                            Fits — {vm.vcpu} vCPU and {vm.ramGB} GB RAM available
                          </Badge>
                        ) : (
                          <Badge className="bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/20">
                            Insufficient capacity — request will be rejected
                          </Badge>
                        )}
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <div className="mb-1 flex justify-between text-xs text-slate-500 dark:text-slate-400">
                            <span>Free vCPU</span>
                            <span>
                              {selectedDestination.freeVcpu} / {selectedDestination.vcpuCapacity}
                            </span>
                          </div>
                          <ProgressBar value={selectedDestination.cpuUtilizationPercent} tone={selectedDestination.freeVcpu >= vm.vcpu ? 'indigo' : 'rose'} />
                        </div>
                        <div>
                          <div className="mb-1 flex justify-between text-xs text-slate-500 dark:text-slate-400">
                            <span>Free RAM</span>
                            <span>
                              {selectedDestination.freeRamGB} / {selectedDestination.ramCapacityGB} GB
                            </span>
                          </div>
                          <ProgressBar value={selectedDestination.ramUtilizationPercent} tone={selectedDestination.freeRamGB >= vm.ramGB ? 'emerald' : 'rose'} />
                        </div>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </Card>
          ) : null}

          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Lifecycle &amp; audit events</h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Newest first. Billing is derived strictly from these persisted timestamps.
            </p>
            <div className="mt-5">
              <EventTimeline
                events={data?.events || []}
                emptyTitle="No events recorded"
                emptyDescription="Lifecycle actions for this VM will appear here."
              />
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <IndianRupee className="h-4 w-4 text-emerald-500" />
              Running cost
            </h2>
            <div className="mt-4 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Per hour while Running</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{formatINR(hourlyTotal)}</p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                approx. {formatINR(hourlyTotal * 24)} / day · {formatINR(hourlyTotal * 730)} / 730-hour month
              </p>
            </div>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">CPU · {vm.vcpu} vCPU × ₹3</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatINR(hourlyCpu)}/h</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">RAM · {vm.ramGB} GB × ₹0.50</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatINR(hourlyRam)}/h</dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2.5 dark:border-slate-800">
                <dt className="font-medium text-slate-700 dark:text-slate-300">Total</dt>
                <dd className="font-bold text-slate-900 dark:text-white">{formatINR(hourlyTotal)}/h</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Charges accrue only during Running intervals. Stopped gaps are never billed, and migration does not reset or interrupt billing. See the
              Billing page for exact event-derived totals.
            </p>
            <Link
              to="/billing"
              className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
            >
              Open billing <span aria-hidden="true">→</span>
            </Link>
          </Card>

          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick status</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">State</dt>
                <dd>
                  <Badge className={VM_STATUS_CLASSES[vm.status]}>{vm.status}</Badge>
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Consumes resources</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">{running ? 'Yes' : 'No'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Accrues charges</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">{running ? 'Yes' : 'No'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Retains host</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">{running || stopped ? 'Yes' : 'No'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Can restart</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">{terminated ? 'No' : 'Yes'}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>

      <Modal
        open={terminateOpen}
        onClose={() => (actionBusy === 'terminate' ? undefined : setTerminateOpen(false))}
        title={`Terminate ${vm.name}?`}
        description="This action is permanent and cannot be undone."
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1.5">
              <p className="font-medium">Terminating this VM will:</p>
              <ul className="list-disc space-y-1 pl-4">
                <li>Permanently release {vm.vcpu} vCPU and {vm.ramGB} GB RAM from {host?.name || host?.id || 'its host'}.</li>
                <li>Stop billing immediately using the termination timestamp.</li>
                <li>Prevent any future start, stop or migration action.</li>
                <li>Keep all audit events and billing history intact.</li>
              </ul>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTerminateOpen(false)} disabled={actionBusy === 'terminate'}>
              Keep VM
            </Button>
            <Button variant="danger" onClick={terminate} loading={actionBusy === 'terminate'} icon={<Trash2 className="h-4 w-4" />}>
              Terminate permanently
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
