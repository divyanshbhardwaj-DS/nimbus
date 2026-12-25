import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Clock,
  Cpu,
  CreditCard,
  Gauge,
  KeyRound,
  MemoryStick,
  Moon,
  Palette,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  UserRound,
  Zap,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { formatINR, formatNumber, formatPercent } from '../lib/format';
import { policyLabel } from '../lib/events';
import type { SettingsResponse } from '../types';
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
} from '../components/ui';

export function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { theme, setTheme } = useTheme();
  const { success, error: toastError } = useToast();

  const [policyBusy, setPolicyBusy] = useState<string | null>(null);
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    setProfileName(user?.name || '');
  }, [user?.name]);

  const { data, loading, error, initialLoading, reload } = useApiData<SettingsResponse>(
    async () => (await api.get<SettingsResponse>('/api/settings')).data,
    []
  );

  const changePolicy = async (policy: string) => {
    if (!data || policy === data.allocationPolicy) return;
    setPolicyBusy(policy);
    try {
      const res = await api.patch<SettingsResponse>('/api/settings/policy', { policy });
      success(
        `Allocation policy set to ${policyLabel(res.data.allocationPolicy)}`,
        'New VM placements and restarts will use this policy immediately.'
      );
      reload();
    } catch (err) {
      toastError('Could not change allocation policy', getErrorMessage(err));
    } finally {
      setPolicyBusy(null);
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setProfileError(null);
    const name = profileName.trim();
    if (name.length < 2 || name.length > 80) {
      setProfileError('Name must be between 2 and 80 characters.');
      return;
    }
    setProfileBusy(true);
    try {
      await api.patch('/api/auth/me', { name });
      await refreshUser();
      success('Profile updated', 'Your display name has been saved.');
    } catch (err) {
      const message = getErrorMessage(err);
      setProfileError(message);
      toastError('Could not update profile', message);
    } finally {
      setProfileBusy(false);
    }
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    if (!passwordForm.currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (passwordForm.newPassword.length < 8 || passwordForm.newPassword.length > 128) {
      setPasswordError('New password must be between 8 and 128 characters.');
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    if (passwordForm.newPassword === passwordForm.currentPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }
    setPasswordBusy(true);
    try {
      await api.patch('/api/auth/password', {
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      success('Password changed', 'Use your new password the next time you sign in.');
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      const message = getErrorMessage(err);
      setPasswordError(message);
      toastError('Could not change password', message);
    } finally {
      setPasswordBusy(false);
    }
  };

  if (initialLoading) {
    return (
      <div>
        <PageHeader title="Settings" subtitle="Allocation policy, system configuration, appearance and account security." />
        <LoadingBlock label="Loading settings…" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div>
        <PageHeader title="Settings" subtitle="Allocation policy, system configuration, appearance and account security." />
        <ErrorBanner message={error} onRetry={reload} />
      </div>
    );
  }

  if (!data) return null;

  const system = data.system;
  const energy = system.energy;

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Allocation policy, centralized cluster configuration, appearance and account security."
        actions={
          <Button variant="outline" onClick={reload} loading={loading} icon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
        }
      />

      {error ? <ErrorBanner message={`Refresh failed: ${error}`} onRetry={reload} className="mb-5" /> : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                  <SlidersHorizontal className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">VM allocation policy</h2>
                  <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                    Applied when creating a VM and when restarting a stopped VM that cannot return to its original host.
                  </p>
                </div>
              </div>
              <Badge className="bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/20">
                Active · {policyLabel(data.allocationPolicy)}
              </Badge>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {data.availablePolicies.map((policy) => {
                const active = policy.id === data.allocationPolicy;
                const isDefault = policy.id === system.defaultAllocationPolicy;
                return (
                  <button
                    key={policy.id}
                    type="button"
                    disabled={!isAdmin || policyBusy !== null}
                    onClick={() => changePolicy(policy.id)}
                    className={`relative rounded-xl border p-4 text-left transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-500/10'
                        : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/50 dark:hover:bg-slate-800/50'
                    } ${!isAdmin ? 'cursor-default opacity-95' : 'cursor-pointer'} disabled:cursor-not-allowed`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{policy.label}</span>
                      <span className="flex items-center gap-1.5">
                        {isDefault ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            Default
                          </span>
                        ) : null}
                        {policyBusy === policy.id ? (
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
                        ) : active ? (
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        ) : (
                          <span className="h-5 w-5 rounded-full border border-slate-300 dark:border-slate-600" />
                        )}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{policy.description}</p>
                    <p className="mt-2 font-mono text-[10px] text-slate-400">{policy.id}</p>
                  </button>
                );
              })}
            </div>

            {!isAdmin ? (
              <p className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Only administrators can change the allocation policy. The current policy still applies to your VM creations and restarts.
              </p>
            ) : (
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                Switching policies is audited and takes effect immediately. Capacity limits, overcommit rules and billing rates remain centralized and
                fixed.
              </p>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Server className="h-4 w-4 text-indigo-500" />
              Centralized cluster configuration
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Single source of truth used by every allocation, billing and energy calculation.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <Server className="h-4 w-4 text-slate-400" />
                <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Physical hosts</p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{system.physicalHosts}</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {system.physicalCpuCoresPerHost} cores · {system.physicalRamGBPerHost} GB RAM each
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <Cpu className="h-4 w-4 text-slate-400" />
                <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">vCPU capacity / host</p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{system.virtualCpuCapacityPerHost} vCPU</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {system.cpuOvercommitRatio}× CPU overcommit ({system.physicalCpuCoresPerHost} cores)
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <MemoryStick className="h-4 w-4 text-slate-400" />
                <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">RAM overcommit</p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{system.ramOvercommitAllowed ? 'Allowed' : 'Not allowed'}</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Hard cap at {system.physicalRamGBPerHost} GB per host</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <CreditCard className="h-4 w-4 text-slate-400" />
                <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">CPU rate</p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                  {formatINR(system.billing.cpuRatePerVcpuHour)}
                  <span className="text-xs font-normal text-slate-400"> / vCPU-hr</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Currency: {system.billing.currency}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <CreditCard className="h-4 w-4 text-slate-400" />
                <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">RAM rate</p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                  {formatINR(system.billing.ramRatePerGBHour)}
                  <span className="text-xs font-normal text-slate-400"> / GB-hr</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Charged only while Running</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <Gauge className="h-4 w-4 text-slate-400" />
                <p className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">VM size limits</p>
                <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                  {system.vmLimits.minVcpu}–{system.vmLimits.maxVcpu} vCPU
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {system.vmLimits.minRamGB}–{system.vmLimits.maxRamGB} GB RAM
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {system.osImages.map((image) => (
                <Badge key={image.id}>
                  {image.name} <span className="text-slate-400">· {image.family}</span>
                </Badge>
              ))}
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 dark:border-slate-800 lg:grid-cols-2">
              <div>
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                  <Zap className="h-4 w-4 text-amber-500" /> Consolidation energy model
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Each powered-off host is estimated to save {energy.wattsPerHost} W for {formatNumber(energy.hoursPerMonth)} hours per month, at{' '}
                  {formatINR(energy.costPerKwhINR)} per kWh. For example, one host saves{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {formatINR(((energy.wattsPerHost * energy.hoursPerMonth) / 1000) * energy.costPerKwhINR)}
                  </span>{' '}
                  per month.
                </p>
              </div>
              <div>
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                  <Clock className="h-4 w-4 text-indigo-500" /> Auto-scaling defaults
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Default threshold {formatPercent(system.autoscaling.defaultThresholdPercent)} cluster CPU, cooldown{' '}
                  {system.autoscaling.defaultCooldownSeconds}s, maximum {system.autoscaling.defaultMaxVms} VMs per group. Background evaluation polls
                  every {Math.round(system.autoscaling.pollIntervalMs / 1000)}s when enabled.
                </p>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Palette className="h-4 w-4 text-indigo-500" />
              Appearance
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Choose how the console looks on this device.</p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`flex items-center gap-3 rounded-xl border p-4 text-left transition ${
                  theme === 'light'
                    ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-500/10'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                }`}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-amber-500 shadow-sm ring-1 ring-slate-200">
                  <Sun className="h-5 w-5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">Light</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">Bright, crisp surfaces</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`flex items-center gap-3 rounded-xl border p-4 text-left transition ${
                  theme === 'dark'
                    ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-500/10'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                }`}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-indigo-300 shadow-sm ring-1 ring-slate-700">
                  <Moon className="h-5 w-5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">Dark</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">Low-light operator theme</span>
                </span>
              </button>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <UserRound className="h-4 w-4 text-indigo-500" />
              Profile
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Email</dt>
                <dd className="break-all text-right font-medium text-slate-900 dark:text-slate-100">{user?.email}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Role</dt>
                <dd>
                  <Badge
                    className={
                      isAdmin
                        ? 'bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/20'
                        : 'bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20'
                    }
                  >
                    {isAdmin ? 'Administrator' : 'Tenant user'}
                  </Badge>
                </dd>
              </div>
              {!isAdmin ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400">Tenant</dt>
                  <dd className="text-right font-medium text-slate-900 dark:text-slate-100">{user?.tenant?.name}</dd>
                </div>
              ) : null}
            </dl>

            <form onSubmit={saveProfile} className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <label htmlFor="profile-name" className="label">
                Display name
              </label>
              <input
                id="profile-name"
                className="input"
                value={profileName}
                minLength={2}
                maxLength={80}
                required
                onChange={(e) => setProfileName(e.target.value)}
              />
              {profileError ? (
                <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">
                  {profileError}
                </p>
              ) : null}
              <Button type="submit" loading={profileBusy} className="mt-3 w-full" icon={<Save className="h-4 w-4" />}>
                Save profile
              </Button>
            </form>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <KeyRound className="h-4 w-4 text-indigo-500" />
              Change password
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Use at least 8 characters. Your current password is required.
            </p>
            <form onSubmit={changePassword} className="mt-4 space-y-3">
              <div>
                <label htmlFor="current-password" className="label">
                  Current password
                </label>
                <input
                  id="current-password"
                  type="password"
                  className="input"
                  autoComplete="current-password"
                  required
                  value={passwordForm.currentPassword}
                  onChange={(e) => setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="new-password" className="label">
                  New password
                </label>
                <input
                  id="new-password"
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                  value={passwordForm.newPassword}
                  onChange={(e) => setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="confirm-password" className="label">
                  Confirm new password
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                  value={passwordForm.confirmPassword}
                  onChange={(e) => setPasswordForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                />
              </div>
              {passwordError ? (
                <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                  {passwordError}
                </p>
              ) : null}
              <Button type="submit" loading={passwordBusy} variant="outline" className="w-full" icon={<KeyRound className="h-4 w-4" />}>
                Update password
              </Button>
            </form>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              Access model
            </h2>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <li>
                <span className="font-semibold text-slate-700 dark:text-slate-200">Administrators</span> manage hosts, policies, all tenants, all VMs,
                live migration, consolidation and cluster-wide billing.
              </li>
              <li>
                <span className="font-semibold text-slate-700 dark:text-slate-200">Tenant users</span> can create and manage only their own VMs, view
                their own events and download their own bill. Host, tenant and policy routes return 403.
              </li>
              <li>Administrator accounts are seeded from server environment variables at startup; public registration always creates a tenant user.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
