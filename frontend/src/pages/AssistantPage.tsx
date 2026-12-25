import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  Building2,
  CheckCircle2,
  Cpu,
  HardDrive,
  History,
  Info,
  MemoryStick,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useApiData } from '../hooks/useApiData';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatINR, formatNumber } from '../lib/format';
import type { AssistantSuggestResponse, Tenant, VM } from '../types';
import {
  Badge,
  Button,
  Card,
  LoadingBlock,
  PageHeader,
} from '../components/ui';

interface SuggestionHistoryItem {
  id: number;
  prompt: string;
  result: AssistantSuggestResponse;
}

const EXAMPLE_PROMPTS = [
  'I need a Python lab for 30 students',
  'Create a machine learning workspace with 16 GB RAM',
  'Set up a Windows Server for a small team',
  'Provision 3 web app VMs with 2 vCPU and 4 GB RAM',
];

export function AssistantPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const navigate = useNavigate();
  const { success, info, error: toastError } = useToast();

  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState<AssistantSuggestResponse | null>(null);
  const [lastPrompt, setLastPrompt] = useState('');
  const [history, setHistory] = useState<SuggestionHistoryItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState('');

  const tenantsQuery = useApiData<Tenant[]>(
    async () => {
      if (!isAdmin) return [];
      return (await api.get<{ items: Tenant[] }>('/api/tenants')).data.items;
    },
    [isAdmin]
  );

  const tenants = tenantsQuery.data || [];
  const effectiveTenantId = isAdmin ? selectedTenantId || tenants[0]?.id || '' : user?.tenant?.id || '';

  const ask = async (event?: FormEvent, overridePrompt?: string) => {
    event?.preventDefault();
    const text = (overridePrompt ?? prompt).trim();
    setRequestError(null);
    setCreateError(null);
    if (text.length < 3) {
      setRequestError('Describe the VM you need in at least 3 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post<AssistantSuggestResponse>('/api/assistant/suggest', { prompt: text });
      setResult(res.data);
      setLastPrompt(text);
      setPrompt(text);
      setHistory((prev) => [{ id: Date.now(), prompt: text, result: res.data }, ...prev].slice(0, 6));
      info('Suggestion ready', 'Nothing was created. Review the proposed specification and confirm below.');
    } catch (err) {
      const message = getErrorMessage(err);
      setRequestError(message);
      toastError('Assistant could not analyze that request', message);
    } finally {
      setSubmitting(false);
    }
  };

  const confirmCreate = async () => {
    if (!result) return;
    setCreateError(null);
    if (isAdmin && !effectiveTenantId) {
      setCreateError('Select the tenant that will own the new VM(s).');
      return;
    }
    const { suggestion } = result;
    const quantity = Math.max(1, Math.min(10, Math.round(Number(suggestion.quantity) || 1)));
    const created: VM[] = [];

    setCreating(true);
    try {
      for (let index = 1; index <= quantity; index += 1) {
        const name = (index === 1 ? suggestion.name : `${suggestion.name}-${index}`).slice(0, 80);
        const payload: Record<string, unknown> = {
          name,
          vcpu: suggestion.vcpu,
          ramGB: suggestion.ramGB,
          osImage: suggestion.osImage,
        };
        if (isAdmin) payload.tenantId = effectiveTenantId;
        const res = await api.post<{ vm: VM }>('/api/vms', payload);
        created.push(res.data.vm);
      }

      success(
        quantity === 1 ? 'Virtual machine created' : `${quantity} virtual machines created`,
        quantity === 1
          ? `${created[0].name} is Running on ${created[0].host?.name || created[0].host?.id || 'a host'}.`
          : 'Every suggested VM was placed by the active allocation policy and is now Running.'
      );
      if (created.length === 1) {
        navigate(`/vms/${encodeURIComponent(created[0].id)}`);
      } else {
        navigate('/vms');
      }
    } catch (err) {
      const message = getErrorMessage(err);
      if (created.length) {
        const detail = `${created.length} of ${quantity} VM(s) were created (${created
          .map((vm) => vm.name)
          .join(', ')}), then allocation failed: ${message}`;
        setCreateError(detail);
        toastError('Assistant request partially completed', detail);
      } else {
        setCreateError(message);
        toastError('Could not create the suggested VM', message);
      }
    } finally {
      setCreating(false);
    }
  };

  const suggestion = result?.suggestion;
  const availability = result?.availability;
  const quantity = suggestion ? Math.max(1, Math.min(10, Math.round(Number(suggestion.quantity) || 1))) : 1;
  const fitsSingle = Boolean(
    suggestion &&
      availability &&
      availability.onlineHosts > 0 &&
      suggestion.vcpu <= availability.largestFreeVcpu &&
      suggestion.ramGB <= availability.largestFreeRamGB
  );
  const hourlyTotal = suggestion ? suggestion.vcpu * 3 + suggestion.ramGB * 0.5 : 0;

  const loadingContext = isAdmin && tenantsQuery.initialLoading && !tenantsQuery.data;

  return (
    <div>
      <PageHeader
        title="VM Assistant"
        subtitle="Describe a workload in plain English. The rule-based assistant proposes a VM specification and never provisions anything until you confirm."
        actions={
          <Button variant="outline" onClick={() => ask(undefined, prompt)} loading={submitting} disabled={!prompt.trim()} icon={<RefreshCw className="h-4 w-4" />}>
            Re-analyze
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card className="p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Describe your lab or workload</h2>
                <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                  Mention the OS, number of students or VMs, and any CPU or RAM requirements. The parser is deterministic and rule-based — no external AI
                  service is called.
                </p>
              </div>
            </div>

            <form onSubmit={(event) => ask(event)} className="mt-5 space-y-3">
              <label htmlFor="assistant-prompt" className="sr-only">
                Workload description
              </label>
              <textarea
                id="assistant-prompt"
                className="input min-h-[104px] resize-y"
                placeholder="e.g. I need a Python lab for 30 students"
                maxLength={1000}
                required
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs text-slate-400">{prompt.trim().length} / 1000 characters</span>
                <Button type="submit" loading={submitting} icon={<Send className="h-4 w-4" />}>
                  Suggest a specification
                </Button>
              </div>
            </form>

            {requestError ? (
              <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                {requestError}
              </div>
            ) : null}

            <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Try an example</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {EXAMPLE_PROMPTS.map((example) => (
                  <button
                    key={example}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setPrompt(example);
                      void ask(undefined, example);
                    }}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          </Card>

          {submitting && !result ? (
            <Card>
              <LoadingBlock label="Analyzing your request…" />
            </Card>
          ) : null}

          {suggestion && availability ? (
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">Suggested specification</h2>
                    <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                      From “{lastPrompt}” · <span className="font-mono text-xs">{suggestion.parser}</span> parser ·{' '}
                      <span className="font-medium">{suggestion.confidence}</span> confidence
                    </p>
                  </div>
                </div>
                <Badge
                  className={
                    fitsSingle
                      ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20'
                      : 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20'
                  }
                >
                  {fitsSingle ? 'Fits on a single host' : 'Needs more capacity than one host has free'}
                </Badge>
              </div>

              <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <Server className="h-3.5 w-3.5" /> VM name
                  </dt>
                  <dd className="mt-1 break-words font-semibold text-slate-900 dark:text-white">{suggestion.name}</dd>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Quantity: {quantity}
                    {quantity > 1 ? ` (named ${suggestion.name}, ${suggestion.name}-2, …)` : ''}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <Cpu className="h-3.5 w-3.5" /> Compute
                  </dt>
                  <dd className="mt-1 font-semibold text-slate-900 dark:text-white">{suggestion.vcpu} vCPU</dd>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Billed at ₹3 per vCPU-hour while Running</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <MemoryStick className="h-3.5 w-3.5" /> Memory
                  </dt>
                  <dd className="mt-1 font-semibold text-slate-900 dark:text-white">{suggestion.ramGB} GB RAM</dd>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">No RAM overcommit · ₹0.50 per GB-hour</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <dt className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <HardDrive className="h-3.5 w-3.5" /> Operating system
                  </dt>
                  <dd className="mt-1 font-semibold text-slate-900 dark:text-white">{suggestion.osImageName}</dd>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">{suggestion.osImage}</p>
                </div>
              </dl>

              <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                <p className="font-medium text-slate-900 dark:text-slate-100">Why this sizing</p>
                <p className="mt-1 leading-relaxed">{suggestion.rationale}</p>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Estimated running cost:{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-200">{formatINR(hourlyTotal)}/hour per VM</span>
                  {quantity > 1 ? ` · ${formatINR(hourlyTotal * quantity)}/hour for all ${quantity}` : ''}. Charges accrue only while Running.
                </p>
              </div>

              <div className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Cluster availability right now</p>
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-slate-500 sm:grid-cols-5 dark:text-slate-400">
                  <div>
                    <p className="uppercase tracking-wide">Online hosts</p>
                    <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">{availability.onlineHosts}</p>
                  </div>
                  <div>
                    <p className="uppercase tracking-wide">Total free vCPU</p>
                    <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">{formatNumber(availability.availableVcpu)}</p>
                  </div>
                  <div>
                    <p className="uppercase tracking-wide">Total free RAM</p>
                    <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">{formatNumber(availability.availableRamGB)} GB</p>
                  </div>
                  <div>
                    <p className="uppercase tracking-wide">Largest vCPU pool</p>
                    <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">{formatNumber(availability.largestFreeVcpu)}</p>
                  </div>
                  <div>
                    <p className="uppercase tracking-wide">Largest RAM pool</p>
                    <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">{formatNumber(availability.largestFreeRamGB)} GB</p>
                  </div>
                </div>
                <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  A single VM must fit on one host. If capacity runs out or hosts are powered off, the normal allocation engine rejects the request and the
                  rejection is logged as an audit event.
                </p>
              </div>

              <div className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-sm text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-medium">Nothing has been created yet</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-indigo-800 dark:text-indigo-300">{result.confirmationMessage}</p>
                  </div>
                </div>

                {isAdmin ? (
                  <div className="mt-4">
                    <label htmlFor="assistant-tenant" className="label">
                      Owning tenant
                    </label>
                    {tenantsQuery.initialLoading && !tenantsQuery.data ? (
                      <p className="text-sm text-slate-500">Loading tenants…</p>
                    ) : tenants.length ? (
                      <select
                        id="assistant-tenant"
                        className="input sm:max-w-md"
                        value={effectiveTenantId}
                        onChange={(e) => setSelectedTenantId(e.target.value)}
                      >
                        {tenants.map((tenant) => (
                          <option key={tenant.id} value={tenant.id}>
                            {tenant.name} ({tenant.email})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                        No tenants exist yet. <Link to="/tenants" className="font-semibold underline">Create a tenant</Link> before confirming a VM
                        creation.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                    <Building2 className="mr-1.5 inline h-4 w-4 text-slate-400" />
                    Owner: <span className="font-semibold text-slate-900 dark:text-slate-100">{user?.tenant?.name}</span> (your tenant)
                  </div>
                )}

                {createError ? (
                  <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="break-words">{createError}</span>
                  </div>
                ) : null}

                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Confirming creates {quantity} VM{quantity === 1 ? '' : 's'} in Running state through the standard allocation API.
                  </p>
                  <Button
                    onClick={confirmCreate}
                    loading={creating}
                    disabled={isAdmin && (loadingContext || !effectiveTenantId)}
                    icon={<CheckCircle2 className="h-4 w-4" />}
                  >
                    Confirm &amp; create {quantity} VM{quantity === 1 ? '' : 's'}
                  </Button>
                </div>
              </div>
            </Card>
          ) : !submitting ? (
            <Card className="p-5">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  <Info className="h-4 w-4" />
                </div>
                <div className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  <p className="font-medium text-slate-800 dark:text-slate-200">No suggestion yet</p>
                  <p className="mt-1">
                    Enter a description above or pick an example. The assistant understands OS names (Ubuntu 22.04/24.04, Debian 12, Windows Server 2022),
                    workload keywords (Python, web, ML, database), student counts, quantities and explicit vCPU / GB values.
                  </p>
                </div>
              </div>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-500" /> How the assistant works
            </h2>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                  1
                </span>
                <span>Your prompt is parsed with deterministic rules — no external AI API or key is required.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                  2
                </span>
                <span>It returns <span className="font-medium">requiresConfirmation: true</span> with a proposed name, size, OS, quantity and rationale.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                  3
                </span>
                <span>Nothing is provisioned until you press confirm. Confirmed requests then go through the normal VM creation API, authorization and allocation engine.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                  4
                </span>
                <span>Suggested values are clamped to configured VM limits. Tenant users can only create VMs for their own tenant.</span>
              </li>
            </ul>
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <History className="h-4 w-4 text-indigo-500" /> This session
            </h2>
            {history.length ? (
              <ul className="mt-4 space-y-2.5">
                {history.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setPrompt(item.prompt);
                        setLastPrompt(item.prompt);
                        setResult(item.result);
                        setCreateError(null);
                      }}
                      className="w-full rounded-xl border border-slate-200 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/5"
                    >
                      <p className="line-clamp-2 text-xs font-medium text-slate-800 dark:text-slate-100">{item.prompt}</p>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {item.result.suggestion.vcpu} vCPU · {item.result.suggestion.ramGB} GB · {item.result.suggestion.osImageName} · qty{' '}
                        {item.result.suggestion.quantity}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                Suggestions you request on this page are kept here for quick comparison. Nothing is stored on the server.
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
