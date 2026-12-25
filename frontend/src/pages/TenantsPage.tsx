import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CreditCard,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useToast } from '../context/ToastContext';
import { formatDateTime, formatINR, formatNumber } from '../lib/format';
import type { Tenant } from '../types';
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

const INITIAL_FORM = {
  name: '',
  email: '',
  userName: '',
  password: '',
};

export function TenantsPage() {
  const { success, error: toastError } = useToast();
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const { data, loading, error, initialLoading, reload } = useApiData<Tenant[]>(
    async () => (await api.get<{ items: Tenant[] }>('/api/tenants')).data.items,
    []
  );

  const openCreate = () => {
    setForm(INITIAL_FORM);
    setFormError(null);
    setShowPassword(false);
    setCreateOpen(true);
  };

  const closeCreate = () => {
    if (submitting) return;
    setCreateOpen(false);
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const name = form.name.trim();
    const email = form.email.trim();
    const userName = form.userName.trim();
    const password = form.password;

    if (name.length < 2 || name.length > 100) {
      setFormError('Tenant name must be between 2 and 100 characters.');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setFormError('Enter a valid email address for the tenant.');
      return;
    }
    if (userName && (userName.length < 2 || userName.length > 80)) {
      setFormError('Login user name must be 2-80 characters, or leave it blank.');
      return;
    }
    if (password && password.length < 8) {
      setFormError('The optional login password must be at least 8 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, string> = { name, email };
      if (userName) payload.userName = userName;
      if (password) payload.password = password;
      const res = await api.post<{ tenant: Tenant; user: { id: string; email: string } | null }>('/api/tenants', payload);
      success(
        `Tenant "${res.data.tenant.name}" created`,
        res.data.user
          ? `A tenant login was created for ${res.data.user.email}.`
          : 'No login was created because no password was supplied. Create the user via registration or recreate the tenant with a password.'
      );
      setCreateOpen(false);
      reload();
    } catch (err) {
      const message = getErrorMessage(err);
      setFormError(message);
      toastError('Could not create tenant', message);
    } finally {
      setSubmitting(false);
    }
  };

  const tenants = data || [];
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? tenants.filter(
        (tenant) =>
          tenant.name.toLowerCase().includes(normalizedQuery) ||
          tenant.email.toLowerCase().includes(normalizedQuery)
      )
    : tenants;

  return (
    <div>
      <PageHeader
        title="Tenants"
        subtitle="Every organization using the cluster, with live VM consumption and event-derived charges."
        actions={
          <>
            <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
              Refresh
            </Button>
            <Button onClick={openCreate} icon={<UserPlus className="h-4 w-4" />}>
              New tenant
            </Button>
          </>
        }
      />

      {error && data ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-5" /> : null}

      <Card className="mb-5 p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tenants by name or email…"
            aria-label="Filter tenants"
            className="input pl-9"
          />
        </div>
      </Card>

      {initialLoading ? (
        <Card>
          <LoadingBlock label="Loading tenants…" />
        </Card>
      ) : error && !data ? (
        <ErrorBanner message={error} onRetry={reload} />
      ) : (
        <Card className="overflow-hidden">
          {filtered.length ? (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                <thead className="bg-slate-50/70 dark:bg-slate-800/40">
                  <tr>
                    <th className="table-th">Tenant</th>
                    <th className="table-th">VMs</th>
                    <th className="table-th">Running resources</th>
                    <th className="table-th">This month</th>
                    <th className="table-th">All-time charges</th>
                    <th className="table-th">Created</th>
                    <th className="table-th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filtered.map((tenant) => {
                    const consumption = tenant.consumption;
                    const vms = consumption?.vms || { total: 0, running: 0, stopped: 0, terminated: 0 };
                    return (
                      <tr key={tenant.id} className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="table-td">
                          <div className="flex items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                              <Building2 className="h-4 w-4" />
                            </div>
                            <div>
                              <Link
                                to={`/tenants/${tenant.id}`}
                                className="font-semibold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
                              >
                                {tenant.name}
                              </Link>
                              <p className="text-xs text-slate-400">{tenant.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="table-td">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{vms.total}</span>
                          <span className="text-slate-400"> total</span>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {vms.running} running · {vms.stopped} stopped · {vms.terminated} terminated
                          </p>
                        </td>
                        <td className="table-td">
                          {consumption && consumption.usedVcpu > 0 ? (
                            <>
                              <span className="font-medium text-slate-800 dark:text-slate-100">{consumption.usedVcpu} vCPU</span>
                              <p className="text-xs text-slate-500 dark:text-slate-400">{formatNumber(consumption.usedRamGB)} GB RAM</p>
                            </>
                          ) : (
                            <Badge>No running VMs</Badge>
                          )}
                        </td>
                        <td className="table-td font-semibold text-slate-900 dark:text-slate-100">
                          {formatINR(consumption?.currentMonthCharges)}
                        </td>
                        <td className="table-td text-slate-600 dark:text-slate-300">
                          {formatINR(consumption?.allTimeCharges)}
                        </td>
                        <td className="table-td text-xs text-slate-500 dark:text-slate-400">{formatDateTime(tenant.createdAt)}</td>
                        <td className="table-td">
                          <div className="flex items-center justify-end gap-1.5">
                            <Link
                              to={`/tenants/${tenant.id}`}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Eye className="h-3.5 w-3.5" /> View
                            </Link>
                            <Link
                              to={`/billing?tenant=${tenant.id}`}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/10"
                            >
                              <CreditCard className="h-3.5 w-3.5" /> Billing
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={<Building2 className="h-5 w-5" />}
              title={normalizedQuery ? 'No tenants match your filter' : 'No tenants yet'}
              description={
                normalizedQuery
                  ? 'Try a different name or email.'
                  : 'Create a tenant to provision VMs, track consumption and generate bills. Tenants can also self-register from the login page.'
              }
              action={
                normalizedQuery ? (
                  <Button variant="outline" onClick={() => setQuery('')}>
                    Clear filter
                  </Button>
                ) : (
                  <Button onClick={openCreate} icon={<Plus className="h-4 w-4" />}>
                    Create first tenant
                  </Button>
                )
              }
            />
          )}
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={closeCreate}
        title="Create a tenant"
        description="Provision an organization. Supplying a password also creates its first login user."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {formError ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              {formError}
            </div>
          ) : null}

          <div>
            <label htmlFor="tenant-name" className="label">
              Tenant / organization name
            </label>
            <input
              id="tenant-name"
              className="input"
              placeholder="e.g. Acme Cloud Labs"
              required
              minLength={2}
              maxLength={100}
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            />
          </div>

          <div>
            <label htmlFor="tenant-email" className="label">
              Tenant email
            </label>
            <input
              id="tenant-email"
              type="email"
              className="input"
              placeholder="billing@acme.example"
              required
              value={form.email}
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Must be unique across tenants and login users.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Tenant login (optional)</p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Without a password, no user is created and the tenant cannot sign in until an account is registered separately.
            </p>
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="tenant-user-name" className="label">
                  Login user name <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  id="tenant-user-name"
                  className="input"
                  placeholder="Defaults to tenant name"
                  minLength={2}
                  maxLength={80}
                  value={form.userName}
                  onChange={(e) => setForm((prev) => ({ ...prev, userName: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="tenant-password" className="label">
                  Initial password <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <div className="relative">
                  <input
                    id="tenant-password"
                    type={showPassword ? 'text' : 'password'}
                    className="input pr-10"
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    value={form.password}
                    onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Share the email and password securely with the tenant; credentials are never shown again.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={closeCreate} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} icon={<UserPlus className="h-4 w-4" />}>
              Create tenant
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
