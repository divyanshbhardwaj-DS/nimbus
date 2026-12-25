import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  FilterX,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../lib/format';
import { EVENT_TYPES, getEventMeta } from '../lib/events';
import type { EventListResponse, EventLogItem, Tenant, VM, VmListResponse } from '../types';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  Pagination,
} from '../components/ui';
import { EventBadge } from '../components/EventTimeline';

interface EventsPageData {
  events: EventListResponse;
  tenants: Tenant[];
  vms: VM[];
}

const PAGE_SIZE = 25;

export function EventsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();

  const tenantFilter = isAdmin ? searchParams.get('tenant') || '' : '';
  const typeFilter = searchParams.get('type') || '';
  const vmFilter = searchParams.get('vm') || '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams);
    if (nextPage > 1) next.set('page', String(nextPage));
    else next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const clearFilters = () => {
    const next = new URLSearchParams();
    if (isAdmin && searchParams.get('tenant')) next.set('tenant', searchParams.get('tenant') || '');
    setSearchParams(next, { replace: true });
  };

  const { data, loading, error, initialLoading, reload } = useApiData<EventsPageData>(async () => {
    const params: Record<string, string | number> = { page, limit: PAGE_SIZE };
    if (tenantFilter) params.tenant = tenantFilter;
    if (typeFilter) params.type = typeFilter;
    if (vmFilter) params.vm = vmFilter;

    const [eventsRes, vmsRes] = await Promise.all([
      api.get<EventListResponse>('/api/events', { params }),
      api.get<VmListResponse>('/api/vms', { params: { limit: 200, page: 1 } }),
    ]);

    let tenants: Tenant[] = [];
    if (isAdmin) {
      tenants = (await api.get<{ items: Tenant[] }>('/api/tenants')).data.items;
    }

    return { events: eventsRes.data, tenants, vms: vmsRes.data.items };
  }, [tenantFilter, typeFilter, vmFilter, page, isAdmin]);

  const hasFilters = Boolean(tenantFilter || typeFilter || vmFilter);
  const events = data?.events;
  const typeOptions = EVENT_TYPES.map((type) => ({ value: type, label: getEventMeta(type).label }));

  const contextLine = (event: EventLogItem) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
      {event.vm ? (
        <Link
          to={`/vms/${encodeURIComponent(event.vm.id)}`}
          className="font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
        >
          {event.vm.name || 'VM'} <span className="font-normal text-slate-400">({event.vm.id})</span>
        </Link>
      ) : null}
      {isAdmin && event.tenant ? <span>Tenant · {event.tenant.name}</span> : null}
      {event.actor ? (
        <span className="inline-flex items-center gap-1">
          <UserRound className="h-3 w-3" />
          {event.actor.name} <span className="text-slate-400">({event.actor.role})</span>
        </span>
      ) : (
        <span className="italic text-slate-400">System</span>
      )}
      {event.sourceHost || event.destinationHost ? (
        <span className="inline-flex items-center gap-1">
          {event.sourceHost?.name || '—'}
          {event.destinationHost ? (
            <>
              <ArrowRight className="h-3 w-3" />
              {event.destinationHost.name || event.destinationHost.id}
            </>
          ) : null}
        </span>
      ) : null}
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Audit Events"
        subtitle={
          isAdmin
            ? 'Immutable trail of lifecycle, migration, allocation, authentication and administrative actions across the cluster.'
            : 'Every lifecycle and allocation event for your tenant’s virtual machines, newest first.'
        }
        actions={
          <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
        }
      />

      {error && data ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-5" /> : null}

      <Card className="mb-5 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex flex-1 flex-wrap items-center gap-3">
            <div className="min-w-[150px] flex-1">
              <label htmlFor="events-type" className="sr-only">
                Event type
              </label>
              <select
                id="events-type"
                className="input"
                value={typeFilter}
                onChange={(e) => setParam('type', e.target.value)}
              >
                <option value="">All event types</option>
                {typeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label} ({option.value})
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[160px] flex-1">
              <label htmlFor="events-vm" className="sr-only">
                Virtual machine
              </label>
              <select id="events-vm" className="input" value={vmFilter} onChange={(e) => setParam('vm', e.target.value)}>
                <option value="">All virtual machines</option>
                {(data?.vms || []).map((vm) => (
                  <option key={vm.id} value={vm.id}>
                    {vm.name} ({vm.id})
                  </option>
                ))}
              </select>
            </div>
            {isAdmin ? (
              <div className="min-w-[170px] flex-1">
                <label htmlFor="events-tenant" className="sr-only">
                  Tenant
                </label>
                <select
                  id="events-tenant"
                  className="input"
                  value={tenantFilter}
                  onChange={(e) => setParam('tenant', e.target.value)}
                >
                  <option value="">All tenants</option>
                  {(data?.tenants || []).map((tenant) => (
                    <option key={tenant.id} value={tenant.id}>
                      {tenant.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
          {hasFilters ? (
            <Button variant="ghost" onClick={clearFilters} icon={<FilterX className="h-4 w-4" />}>
              Clear filters
            </Button>
          ) : null}
        </div>
        {!isAdmin ? (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5" /> Events are automatically restricted to your tenant account.
          </p>
        ) : null}
      </Card>

      {initialLoading ? (
        <Card>
          <LoadingBlock label="Loading audit events…" />
        </Card>
      ) : error && !data ? (
        <ErrorBanner message={error} onRetry={reload} />
      ) : (
        <Card className="overflow-hidden">
          {events && events.items.length ? (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                  <thead className="bg-slate-50/70 dark:bg-slate-800/40">
                    <tr>
                      <th className="table-th">Timestamp</th>
                      <th className="table-th">Event</th>
                      <th className="table-th">Message &amp; context</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {events.items.map((event) => (
                      <tr key={event.id} className="align-top transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="table-td whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                          {formatDateTime(event.timestamp)}
                        </td>
                        <td className="table-td align-top">
                          <EventBadge type={event.type} />
                          <p className="mt-1 font-mono text-[10px] text-slate-400">{event.type}</p>
                        </td>
                        <td className="table-td max-w-2xl whitespace-normal">
                          <p className="break-words text-sm text-slate-800 dark:text-slate-200">{event.message}</p>
                          <div className="mt-1.5">{contextLine(event)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={events.page} pages={events.pages} total={events.total} onChange={setPage} />
            </>
          ) : (
            <EmptyState
              icon={<Activity className="h-5 w-5" />}
              title={hasFilters ? 'No events match these filters' : 'No audit events yet'}
              description={
                hasFilters
                  ? 'Try a different event type, VM or tenant.'
                  : 'Actions like creating a VM, stopping it, migrating it or changing the policy will appear here.'
              }
              action={
                hasFilters ? (
                  <Button variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          )}
        </Card>
      )}

      {data && data.vms.length && vmFilter && !data.vms.some((vm) => vm.id === vmFilter) ? (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          The selected VM filter is not in your visible VM list; showing no matching events.
        </p>
      ) : null}
    </div>
  );
}
