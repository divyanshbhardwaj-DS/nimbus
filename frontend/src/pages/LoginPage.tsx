import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate, Link } from 'react-router-dom';
import { ArrowRight, Cpu, Eye, EyeOff, Lock, Mail, MemoryStick, Server, ShieldCheck, UserRound, Building2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getErrorMessage } from '../lib/api';
import { Button } from '../components/ui';

type Mode = 'login' | 'register';

export function LoginPage() {
  const { user, initializing, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    tenantName: '',
    email: '',
    password: '',
  });

  const from = (location.state as { from?: string } | null)?.from || '/';

  if (!initializing && user) return <Navigate to={from} replace />;

  const update = (field: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login({ email: form.email.trim(), password: form.password });
      } else {
        await register({
          name: form.name.trim(),
          tenantName: form.tenantName.trim(),
          email: form.email.trim(),
          password: form.password,
        });
      }
      navigate(from, { replace: true });
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to complete authentication.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-slate-950 lg:flex-row">
      <div className="pointer-events-none absolute -left-40 top-[-120px] h-[420px] w-[420px] rounded-full bg-indigo-600/30 blur-3xl" />
      <div className="pointer-events-none absolute bottom-[-160px] left-1/3 h-[380px] w-[380px] rounded-full bg-violet-600/20 blur-3xl" />

      {/* Brand panel */}
      <section className="relative z-10 flex flex-col justify-between px-6 pb-8 pt-8 sm:px-10 lg:w-[48%] lg:px-14 lg:py-12">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-base font-bold text-white shadow-lg shadow-indigo-600/30">
            N
          </span>
          <div className="leading-tight">
            <p className="text-lg font-bold tracking-tight text-white">NimbusLab</p>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">Cloud Console</p>
          </div>
        </div>

        <div className="my-10 max-w-xl lg:my-0">
          <span className="inline-flex items-center gap-2 rounded-full border border-indigo-400/20 bg-indigo-400/10 px-3 py-1 text-xs font-medium text-indigo-200">
            <ShieldCheck className="h-3.5 w-3.5" />
            Private cloud resource management
          </span>
          <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl lg:text-[2.75rem]">
            Every vCPU, GB and rupee —{' '}
            <span className="bg-gradient-to-r from-indigo-300 via-violet-300 to-sky-300 bg-clip-text text-transparent">
              under one roof.
            </span>
          </h1>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-slate-300">
            Allocate virtual machines across physical hosts with Best-Fit or First-Fit placement, track live utilization,
            and bill every running second from persisted lifecycle events.
          </p>

          <dl className="mt-8 grid max-w-lg grid-cols-3 gap-3">
            {[
              { icon: Server, value: '4 hosts', label: '96 vCPU cluster' },
              { icon: Cpu, value: '1.5×', label: 'CPU overcommit' },
              { icon: MemoryStick, value: '128 GB', label: 'No RAM overcommit' },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-white/10 bg-white/5 p-3 backdrop-blur">
                <item.icon className="h-4 w-4 text-indigo-300" />
                <dt className="mt-2 text-sm font-semibold text-white">{item.value}</dt>
                <dd className="mt-0.5 text-[11px] leading-snug text-slate-400">{item.label}</dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="text-xs text-slate-500">NimbusLab · Cloud Hackathon 2026 · Problem 1</p>
      </section>

      {/* Form panel */}
      <section className="relative z-10 flex flex-1 items-center justify-center px-4 pb-10 sm:px-8 lg:px-12 lg:pb-0">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xl shadow-black/20 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-6 flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {(['login', 'register'] as Mode[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => switchMode(item)}
                className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition ${
                  mode === item
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {item === 'login' ? 'Sign in' : 'Create tenant account'}
              </button>
            ))}
          </div>

          <div className="mb-6">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {mode === 'login' ? 'Welcome back' : 'Start your NimbusLab workspace'}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {mode === 'login'
                ? 'Sign in with your administrator or tenant credentials.'
                : 'Create a tenant organization and its first user. Tenant accounts manage only their own resources.'}
            </p>
          </div>

          {error ? (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
            >
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' ? (
              <>
                <div>
                  <label htmlFor="login-name" className="label">
                    Your name
                  </label>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="login-name"
                      className="input pl-9"
                      placeholder="Asha Rao"
                      autoComplete="name"
                      required
                      minLength={2}
                      maxLength={80}
                      value={form.name}
                      onChange={(e) => update('name', e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="login-tenant" className="label">
                    Organization / tenant name
                  </label>
                  <div className="relative">
                    <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="login-tenant"
                      className="input pl-9"
                      placeholder="Asha Labs"
                      autoComplete="organization"
                      required
                      minLength={2}
                      maxLength={100}
                      value={form.tenantName}
                      onChange={(e) => update('tenantName', e.target.value)}
                    />
                  </div>
                </div>
              </>
            ) : null}

            <div>
              <label htmlFor="login-email" className="label">
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-email"
                  type="email"
                  className="input pl-9"
                  placeholder="you@organization.com"
                  autoComplete="email"
                  required
                  value={form.email}
                  onChange={(e) => update('email', e.target.value)}
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="label">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  className="input px-9"
                  placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter your password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'register' ? 8 : undefined}
                  maxLength={128}
                  value={form.password}
                  onChange={(e) => update('password', e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" loading={submitting} className="mt-2 w-full">
              {mode === 'login' ? 'Sign in to console' : 'Create account & sign in'}
              {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
            </Button>
          </form>

          <p className="mt-5 text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {mode === 'login' ? (
              <>
                New to NimbusLab?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                >
                  Create a tenant account
                </button>
              </>
            ) : (
              <>
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                >
                  Sign in instead
                </button>
              </>
            )}
          </p>
          <p className="mt-2 text-center text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
            Administrator accounts are provisioned from server environment variables, never through public signup.
          </p>
          <div className="mt-4 text-center">
            <Link to="/" className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300">
              Back to console
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
