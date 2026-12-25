import { ArrowRight, Clock, UserRound } from 'lucide-react';
import type { EventLogItem } from '../types';
import { EVENT_TONE_CLASSES, getEventMeta } from '../lib/events';
import { formatDateTime, relativeTime } from '../lib/format';
import { Badge, EmptyState } from './ui';

export function EventBadge({ type }: { type: string }) {
  const meta = getEventMeta(type);
  return <Badge className={EVENT_TONE_CLASSES[meta.tone]}>{meta.label}</Badge>;
}

export function EventRow({ event, compact = false }: { event: EventLogItem; compact?: boolean }) {
  const meta = getEventMeta(event.type);
  const dotTone: Record<string, string> = {
    success: 'bg-emerald-500',
    info: 'bg-sky-500',
    warning: 'bg-amber-500',
    danger: 'bg-rose-500',
    accent: 'bg-indigo-500',
    neutral: 'bg-slate-400',
  };
  return (
    <li className={`relative flex gap-3 ${compact ? 'pb-4' : 'pb-5'} last:pb-0`}>
      <div className="relative flex w-4 shrink-0 justify-center">
        <span className={`mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-slate-900 ${dotTone[meta.tone]}`} />
        <span className="absolute bottom-[-4px] top-4 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <EventBadge type={event.type} />
          <span className="text-xs text-slate-400 dark:text-slate-500" title={formatDateTime(event.timestamp)}>
            {relativeTime(event.timestamp)}
          </span>
        </div>
        <p className="mt-1.5 break-words text-sm text-slate-700 dark:text-slate-300">{event.message}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          {event.vm ? (
            <span className="font-medium text-slate-600 dark:text-slate-300">
              {event.vm.name || 'VM'} <span className="font-normal text-slate-400">({event.vm.id})</span>
            </span>
          ) : null}
          {event.tenant ? <span>Tenant: {event.tenant.name}</span> : null}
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
          {event.actor ? (
            <span className="inline-flex items-center gap-1">
              <UserRound className="h-3 w-3" />
              {event.actor.name}
            </span>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function EventTimeline({
  events,
  emptyTitle = 'No events yet',
  emptyDescription = 'Lifecycle and audit activity will appear here as it happens.',
}: {
  events: EventLogItem[];
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (!events.length) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        icon={<Clock className="h-5 w-5" />}
      />
    );
  }
  return (
    <ol className="flow-root">
      {events.map((event) => (
        <EventRow key={event.id} event={event} />
      ))}
    </ol>
  );
}
