import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useI18n } from '@/shared/i18n';
import { formatDate, formatNumber } from '@/shared/utils/format';
import { fetchDeliveries, ReportRequestError } from '@/shared/utils/report-requests';
import { messages, ubDay, ubTime, type Message } from './history';

const RANGES = [7, 30, 90] as const;

/** Who got which Teams reminder and when, from the workflow's stored deliveries. Admin only, like the directory. */
export function ReminderHistoryPage() {
  const { t, locale } = useI18n();
  const [params, setParams] = useSearchParams();
  const days = RANGES.find(d => String(d) === params.get('days')) ?? 30;
  const person = params.get('to');
  const set = (change: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) v === null ? next.delete(k) : next.set(k, v);
    setParams(next, { replace: true });
  };
  const [opened, setOpened] = useState<string | null>(null);
  const { data, error, isLoading } = useQuery({ queryKey: ['deliveries', days], queryFn: () => fetchDeliveries(days) });
  const n = (v: number) => formatNumber(v, locale);
  const who = (m: Message) => (m.channel ? t('history.channel') : m.recipient ?? '—');
  const when = (iso: string) => `${formatDate(ubDay(iso), locale)} ${ubTime(iso)}`;

  const all = messages(data?.deliveries ?? []);
  const people = [...Map.groupBy(all, m => m.recipientId)].map(([id, list]) => ({
    id, name: who(list[0]), count: list.length, failed: list.filter(m => m.failure).length, last: list[0].at,
  }));
  const shown = person ? all.filter(m => m.recipientId === person) : all;
  const failed = all.filter(m => m.failure).length;

  if (error) return <p role="alert" className="rounded-lg border bg-card p-4 text-sm">
    {error instanceof ReportRequestError && error.status === 403 ? t('history.adminOnly') : t('state.error')}
  </p>;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xl font-medium">{isLoading ? t('state.loading') : <>
        {t('history.verdict', { days: n(days), people: n(people.length), n: n(all.length) })}
        {failed > 0 && <span className="text-breached"> {t('history.failedSome', { n: n(failed) })}</span>}
      </>}</p>
      <div role="group" aria-label={t('history.range')} className="inline-flex overflow-hidden rounded-md border bg-background">
        {RANGES.map(d => <button key={d} type="button" aria-pressed={d === days} onClick={() => set({ days: String(d) })}
          className={cn('h-9 px-3 text-sm not-first:border-l', d === days ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent')}>
          {t('history.days', { n: d })}
        </button>)}
      </div>
    </div>
    <p className="max-w-prose text-xs text-muted-foreground">{t('history.note')}</p>

    {isLoading && <div role="status" aria-label={t('state.loading')} className="h-64 animate-pulse rounded-lg bg-border" />}
    {data && all.length === 0 && <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">{t('history.empty')}</p>}
    {all.length > 0 && <div className="space-y-5">
      <div className="max-w-2xl overflow-hidden rounded-lg border bg-card">
        <Table aria-label={t('history.people')}>
          <TableHeader><TableRow>
            <TableHead>{t('history.colRecipient')}</TableHead>
            <TableHead className="text-right">{t('history.colCount')}</TableHead>
            <TableHead className="text-right">{t('history.colFailed')}</TableHead>
            <TableHead>{t('history.colLast')}</TableHead>
          </TableRow></TableHeader>
          <TableBody>{[{ id: null, name: null, count: all.length, failed, last: all[0].at }, ...people].map(p => {
            const on = person === p.id;
            return <TableRow key={p.id ?? ''} data-state={on ? 'selected' : undefined} className="cursor-pointer" onClick={() => set({ to: p.id })}>
              <TableCell className={cn('max-w-40 truncate', on && 'font-medium')}>
                <button type="button" aria-pressed={on} className="truncate text-left" onClick={e => { e.stopPropagation(); set({ to: p.id }); }}>{p.name ?? t('history.all')}</button>
              </TableCell>
              <TableCell className="text-right tabular-nums">{n(p.count)}</TableCell>
              <TableCell className={cn('text-right tabular-nums', p.failed ? 'text-breached' : 'text-muted-foreground')}>{n(p.failed)}</TableCell>
              <TableCell className="text-xs tabular-nums text-muted-foreground">{when(p.last)}</TableCell>
            </TableRow>;
          })}</TableBody>
        </Table>
      </div>

      <div className="min-w-0 overflow-hidden rounded-lg border bg-card">
        <Table aria-label={t('nav.history')}>
          <TableHeader><TableRow>
            <TableHead>{t('history.colTime')}</TableHead>
            {!person && <TableHead>{t('history.colRecipient')}</TableHead>}
            <TableHead>{t('history.colKind')}</TableHead>
            <TableHead>{t('history.colTickets')}</TableHead>
            <TableHead>{t('history.colStatus')}</TableHead>
            <TableHead><span className="sr-only">{t('history.text')}</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{shown.map(m => {
            const open = opened === m.key;
            return <Fragment key={m.key}>
              <TableRow aria-expanded={open} className="cursor-pointer" onClick={() => setOpened(open ? null : m.key)}>
                <TableCell className="font-mono text-xs tabular-nums">{when(m.at)}</TableCell>
                {!person && <TableCell className="max-w-44 truncate">{who(m)}</TableCell>}
                <TableCell>{m.kind === 'escalation' && m.level !== null ? t('history.level', { n: m.level }) : t('history.firstResponse')}</TableCell>
                <TableCell className="max-w-56 truncate font-mono text-xs" title={m.ticketKeys.join(', ')}>{m.ticketKeys.join(', ') || '—'}</TableCell>
                <TableCell>{m.failure
                  ? <span className="rounded bg-breached/15 px-1.5 py-0.5 text-xs text-breached">{t('history.failed')} · {m.failure}</span>
                  : m.incomplete ? <span className="text-xs text-muted-foreground">{t('history.incomplete')}</span>
                  : <span className="text-xs text-healthy">{t('history.delivered')}</span>}</TableCell>
                <TableCell className="w-10 text-right">
                  <button type="button" aria-label={t('history.text')} aria-expanded={open} onClick={e => { e.stopPropagation(); setOpened(open ? null : m.key); }}
                    className="rounded p-1 text-muted-foreground hover:text-foreground">
                    <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
                  </button>
                </TableCell>
              </TableRow>
              {open && <TableRow className="hover:bg-transparent">
                <TableCell colSpan={person ? 5 : 6} className="whitespace-normal">
                  <pre className="max-h-80 overflow-auto rounded-md bg-muted p-3 font-sans text-xs leading-5 whitespace-pre-wrap">{m.text}</pre>
                </TableCell>
              </TableRow>}
            </Fragment>;
          })}</TableBody>
        </Table>
        {data?.truncated && <p className="border-t px-3 py-2 text-xs text-muted-foreground">{t('history.truncated')}</p>}
      </div>
    </div>}
  </div>;
}
