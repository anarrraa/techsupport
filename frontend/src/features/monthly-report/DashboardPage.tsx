import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useI18n } from '@/shared/i18n';
import { CURRENT_MONTH } from '@/shared/utils/api-client';
import { formatMonth, formatNumber, formatPercent, shiftMonth } from '@/shared/utils/format';
import { fetchStats } from '@/shared/utils/report-requests';
import { assigneeKey, breakdown, PROJECT_NAME, PROJECTS, summarize, ubDate, ubMonth } from './stats';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTHS = Array.from({ length: 12 }, (_, i) => shiftMonth(CURRENT_MONTH, i - 11));
const COLOR: Record<string, string> = { DC: 'var(--chart-1)', SHT: 'var(--chart-2)', APUT: 'var(--chart-3)' };
const axis = { tick: { fontSize: 11, fill: 'var(--muted-foreground)' }, tickLine: false, axisLine: false } as const;
const tooltipStyle = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--popover-foreground)', fontSize: 12 };

const PALETTE = Array.from({ length: 8 }, (_, i) => `var(--chart-${i + 1})`);

/** A donut with its legend beside it; past 7 slices the rest merge into one "other" slice. */
function Donut({ rows, other, format, colors = {} }: { rows: [string, number][]; other: string; format: (v: number) => string; colors?: Record<string, string> }) {
  const sorted = rows.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const rest = sorted.slice(7).reduce((sum, [, v]) => sum + v, 0);
  // A Jira value may itself be called like the "other" slice; the Map adds them into one slice.
  const slices = new Map(sorted.slice(0, 7));
  if (rest) slices.set(other, (slices.get(other) ?? 0) + rest);
  const data = [...slices].map(([name, value], i) => ({ name, value, fill: colors[name] ?? PALETTE[i % PALETTE.length] }));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  if (!total) return <p className="p-4 text-sm text-muted-foreground">—</p>;
  return <div className="grid items-center gap-4 p-4 sm:grid-cols-[120px_minmax(0,1fr)]">
    <div className="relative mx-auto size-[120px]">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="64%" outerRadius="100%" paddingAngle={data.length > 1 ? 1.5 : 0} stroke="none" startAngle={90} endAngle={-270} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => format(Number(v))} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl font-semibold tabular-nums">{format(total)}</span>
      </div>
    </div>
    <ul className="min-w-0 space-y-1.5 text-[13px]">{data.map(d => <li key={d.name} className="flex items-center gap-2">
      <span className="size-2.5 shrink-0 rounded-sm" style={{ background: d.fill }} aria-hidden />
      <span className="min-w-0 flex-1 truncate" title={d.name}>{d.name}</span>
      <span className="tabular-nums">{format(d.value)}</span>
      <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(d.value / total * 100)}%</span>
    </li>)}</ul>
  </div>;
}

function Panel({ title, hint, className, children }: { title: string; hint?: string; className?: string; children: ReactNode }) {
  return <section className={cn('min-w-0 rounded-lg border bg-card', className)}>
    <div className="border-b px-4 py-3"><h2 className="font-semibold">{title}</h2>{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}</div>
    {children}
  </section>;
}

export function DashboardPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const month = MONTHS.includes(params.get('month') ?? '') ? params.get('month')! : CURRENT_MONTH;
  const project = PROJECTS.find(p => p === params.get('project')) ?? null;
  const set = (change: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) v === null ? next.delete(k) : next.set(k, v);
    setParams(next, { replace: true });
  };
  const { data, error, isLoading, isFetching } = useQuery({ queryKey: ['jira-stats'], queryFn: () => fetchStats(), staleTime: 10 * 60_000 });
  const refresh = useMutation({ mutationFn: () => fetchStats(true), onSuccess: result => queryClient.setQueryData(['jira-stats'], result) });

  const n = (v: number) => formatNumber(v, locale);
  const pct = (v: number | null) => (v === null ? '—' : formatPercent(v, locale));
  const hours = (min: number | null) => (min === null ? '—' : `${formatNumber(Math.round(min / 6) / 10, locale)} ${t('stats.h')}`);
  const short = (m: string) => (m.endsWith('-01') ? m.slice(0, 4) : String(Number(m.slice(5))));

  if (error && !data) return <div role="alert" className="space-y-2 rounded-lg border bg-card p-4 text-sm">
    <p>{t('stats.error')}</p><Button onClick={() => void queryClient.invalidateQueries({ queryKey: ['jira-stats'] })}>{t('dash.refresh')}</Button>
  </div>;
  if (isLoading || !data) return <div role="status" className="space-y-3">
    <p className="text-sm text-muted-foreground">{t('stats.loading')}</p>
    <div className="h-24 animate-pulse rounded-lg bg-border" /><div className="h-72 animate-pulse rounded-lg bg-border" />
  </div>;

  const rows = project ? data.rows.filter(r => r.project === project) : data.rows;
  const now = summarize(rows, month);
  const before = summarize(rows, shiftMonth(month, -1));
  const trend = MONTHS.map(m => ({
    month: m, label: short(m),
    ...Object.fromEntries(PROJECTS.map(p => [p, rows.filter(r => r.project === p && ubMonth(r.created) === m).length])),
    resolved: summarize(rows, m).resolved,
    ...Object.fromEntries(PROJECTS.map(p => [`h${p}`, (x => x === null ? null : Math.round(x / 6) / 10)(summarize(rows.filter(r => r.project === p), m).avgMinutes)])),
  }));
  const shownProjects = project ? [project] : PROJECTS;
  const people = breakdown(rows, month, assigneeKey, 'unassigned').map(p => ({
    ...p, id: p.name, name: rows.find(r => assigneeKey(r) === p.name)?.assignee ?? t('stats.unassigned'),
  }));
  const resolvedBy = (id: string, pr: string) =>
    rows.filter(r => assigneeKey(r) === id && r.project === pr && r.resolved && ubMonth(r.resolved) === month).length;
  const perPerson = people.filter(p => p.resolved > 0).map(p => ({ id: p.id, name: p.name, ...Object.fromEntries(PROJECTS.map(pr => [pr, resolvedBy(p.id, pr)])) }));
  const days = Array.from({ length: new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate() }, (_, i) => {
    const day = `${month}-${String(i + 1).padStart(2, '0')}`;
    return { day: String(i + 1), created: rows.filter(r => ubDate(r.created) === day).length, resolved: rows.filter(r => r.resolved && ubDate(r.resolved) === day).length };
  });
  const openNow = [...Map.groupBy(rows.filter(r => r.open), r => r.status)].map(([status, list]) => ({
    status, total: list.length, ...Object.fromEntries(PROJECTS.map(p => [p, list.filter(r => r.project === p).length])),
  })).sort((a, b) => b.total - a.total);
  const heat = [...new Set(rows.filter(r => r.resolved).map(assigneeKey))].map(id => ({
    id, name: rows.find(r => assigneeKey(r) === id)?.assignee ?? t('stats.unassigned'),
    counts: MONTHS.map(m => rows.filter(r => assigneeKey(r) === id && r.resolved && ubMonth(r.resolved) === m).length),
  })).filter(p => p.counts.some(Boolean)).sort((a, b) => b.counts.reduce((x, y) => x + y) - a.counts.reduce((x, y) => x + y));
  const heatMax = Math.max(1, ...heat.flatMap(p => p.counts));

  const kpis: [string, string, number | null, boolean | null][] = [
    [t('stats.created'), n(now.created), now.created - before.created, null],
    [t('stats.resolved'), n(now.resolved), now.resolved - before.resolved, false],
    [t('stats.openAtEnd'), n(now.openAtEnd), now.openAtEnd - before.openAtEnd, true],
    [t('stats.avgHours'), hours(now.avgMinutes), null, null],
    [t('stats.frMet'), pct(now.firstResponseMet), null, null],
    [t('stats.resMet'), pct(now.resolutionMet), null, null],
    [t('stats.labor'), n(Math.round(now.laborHours * 10) / 10), null, null],
  ];

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center rounded-md border bg-background">
        <Button variant="ghost" size="icon" className="size-10" aria-label={t('dash.prev')} disabled={month === MONTHS[0]} onClick={() => set({ month: shiftMonth(month, -1) })}><ChevronLeft /></Button>
        <select aria-label={t('dash.month')} value={month} onChange={e => MONTH.test(e.target.value) && set({ month: e.target.value })} className="h-10 bg-transparent px-1 text-sm outline-none">
          {[...MONTHS].reverse().map(m => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
        </select>
        <Button variant="ghost" size="icon" className="size-10" aria-label={t('dash.next')} disabled={month === CURRENT_MONTH} onClick={() => set({ month: shiftMonth(month, 1) })}><ChevronRight /></Button>
      </div>
      <div role="group" aria-label={t('stats.project')} className="inline-flex overflow-hidden rounded-md border bg-background">
        {[null, ...PROJECTS].map(p => <button key={p ?? 'all'} type="button" aria-pressed={p === project} onClick={() => set({ project: p })}
          className={cn('h-10 px-3 text-sm not-first:border-l', p === project ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent')}>
          {p ? PROJECT_NAME[p] : t('stats.allProjects')}
        </button>)}
      </div>
      <Button variant="ghost" className="h-10" onClick={() => refresh.mutate()} disabled={isFetching || refresh.isPending}>
        <RefreshCw className={cn((isFetching || refresh.isPending) && 'animate-spin')} aria-hidden />{t('dash.refresh')}
      </Button>
      <span className="text-xs text-muted-foreground">{t('stats.fetchedAt', { time: new Date(Date.parse(data.fetchedAt) + 8 * 3_600_000).toISOString().slice(11, 16) })}</span>
    </div>
    {(refresh.isError || error) && <p role="alert" className="text-sm text-destructive">{t('stats.error')}</p>}

    <p className="max-w-4xl text-xl leading-snug font-medium text-balance">
      {t('stats.verdict', { month: formatMonth(month, locale), scope: project ? PROJECT_NAME[project] : t('stats.threeSystems'), created: n(now.created), resolved: n(now.resolved), open: n(now.openAtEnd) })}
      {now.avgMinutes !== null && ` ${t('stats.verdictHours', { hours: hours(now.avgMinutes) })}`}
    </p>

    {/* 1. KPI strip */}
    {/* gap-px over a border-colored grid draws the cell dividers at every column count. */}
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4 xl:grid-cols-7">
      {kpis.map(([label, value, delta, lowerIsBetter]) => <div key={label} className="bg-card p-3">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="mt-1 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold tabular-nums">{value}</span>
          {delta !== null && delta !== 0 && <span title={t('dash.vsPrev')} className={cn('text-xs tabular-nums',
            lowerIsBetter === null ? 'text-muted-foreground' : (delta < 0) === lowerIsBetter ? 'text-healthy' : 'text-breached')}>{delta > 0 ? '+' : '−'}{n(Math.abs(delta))}</span>}
        </dd>
      </div>)}
    </dl>
    <p className="text-xs leading-5 text-muted-foreground">{t('stats.coverage', {
      fr: now.firstResponse.measured, frTotal: now.created, pending: now.firstResponse.pending, missing: now.firstResponse.missing,
      res: now.resolution.measured, resTotal: now.resolved, timed: now.timed,
    })}</p>

    <div className="grid gap-5 xl:grid-cols-2">
      {/* 2. Created per month by system, resolved as a line */}
      <Panel title={t('stats.trendTitle')} hint={t('stats.trendHint')}>
        <div className="h-64 p-3">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={trend} margin={{ top: 8, right: 8, bottom: 0, left: -20 }} className="cursor-pointer"
              onClick={e => { const m = trend[Number(e?.activeTooltipIndex)]?.month; if (m) set({ month: m }); }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" {...axis} interval={0} />
              <YAxis {...axis} allowDecimals={false} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} labelFormatter={(_, p) => formatMonth(String(p?.[0]?.payload?.month ?? month), locale)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {shownProjects.map(p => <Bar key={p} dataKey={p} name={PROJECT_NAME[p]} stackId="c" fill={COLOR[p]} />)}
              <Line dataKey="resolved" name={t('stats.resolved')} stroke="var(--foreground)" strokeWidth={2} dot={{ r: 2 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      {/* 3. Average Jira SLA hours to resolve, per system */}
      <Panel title={t('stats.hoursTitle')} hint={t('stats.hoursHint')}>
        <div className="h-64 p-3">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trend} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" {...axis} interval={0} />
              <YAxis {...axis} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(_, p) => formatMonth(String(p?.[0]?.payload?.month ?? month), locale)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {shownProjects.map(p => <Line key={p} dataKey={`h${p}`} name={PROJECT_NAME[p]} stroke={COLOR[p]} strokeWidth={2} dot={{ r: 2 }} connectNulls unit={` ${t('stats.h')}`} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Panel>
    </div>

    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {/* Share of the month's tickets per system */}
      <Panel title={t('stats.share')} hint={t('stats.createdIn', { month: formatMonth(month, locale) })}>
        <Donut rows={shownProjects.map(p => [PROJECT_NAME[p], summarize(rows.filter(r => r.project === p), month).created])} other={t('stats.other')} format={n}
          colors={Object.fromEntries(PROJECTS.map(p => [PROJECT_NAME[p], COLOR[p]]))} />
      </Panel>
      {/* Who resolved the month's tickets */}
      <Panel title={t('stats.personShare')} hint={t('stats.resolvedIn', { month: formatMonth(month, locale) })}>
        <Donut rows={people.map(p => [p.name, p.resolved])} other={t('stats.other')} format={n} />
      </Panel>
      {/* Jira SLA met per system */}
      <Panel title={t('stats.slaTitle')} hint={t('stats.slaHint')}>
        <div className="h-[182px] p-3">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={shownProjects.map(p => {
              const s = summarize(rows.filter(r => r.project === p), month);
              const share = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 10);
              return { name: PROJECT_NAME[p], fr: share(s.firstResponseMet), res: share(s.resolutionMet) };
            })} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="name" {...axis} />
              <YAxis {...axis} domain={[0, 100]} unit="%" />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} formatter={(v) => (v === null || v === undefined ? '—' : `${v}%`)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="fr" name={t('stats.frMetShort')} fill="var(--chart-6)" radius={[3, 3, 0, 0]} />
              <Bar dataKey="res" name={t('stats.resMetShort')} fill="var(--chart-4)" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
    </div>

    {/* 4. Per system */}
    <Panel title={t('stats.bySystem')} hint={formatMonth(month, locale)}>
      <Table className="tabular-nums">
        <TableHeader><TableRow>
          <TableHead>{t('stats.system')}</TableHead>
          <TableHead className="text-right">{t('stats.created')}</TableHead>
          <TableHead className="text-right">{t('stats.resolved')}</TableHead>
          <TableHead className="text-right">{t('stats.openAtEnd')}</TableHead>
          <TableHead className="text-right">{t('stats.avg')}</TableHead>
          <TableHead className="text-right">{t('stats.median')}</TableHead>
          <TableHead className="text-right">{t('stats.frMetShort')}</TableHead>
          <TableHead className="text-right">{t('stats.resMetShort')}</TableHead>
          <TableHead className="text-right">{t('stats.labor')}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{shownProjects.map(p => {
          const s = summarize(rows.filter(r => r.project === p), month);
          return <TableRow key={p} data-state={p === project ? 'selected' : undefined}>
            <TableCell><span className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: COLOR[p] }} aria-hidden />{PROJECT_NAME[p]}</span></TableCell>
            <TableCell className="text-right">{n(s.created)}</TableCell>
            <TableCell className="text-right">{n(s.resolved)}</TableCell>
            <TableCell className="text-right">{n(s.openAtEnd)}</TableCell>
            <TableCell className="text-right" title={t('stats.timed', { n: s.timed })}>{hours(s.avgMinutes)}</TableCell>
            <TableCell className="text-right">{hours(s.medianMinutes)}</TableCell>
            <TableCell className="text-right">{pct(s.firstResponseMet)}</TableCell>
            <TableCell className="text-right">{pct(s.resolutionMet)}</TableCell>
            <TableCell className="text-right">{n(Math.round(s.laborHours * 10) / 10)}</TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </Panel>

    {/* 5. Per person */}
    <Panel title={t('stats.byPerson')} hint={t('stats.byPersonHint')}>
      <Table className="tabular-nums">
        <TableHeader><TableRow>
          <TableHead>{t('stats.person')}</TableHead>
          <TableHead className="text-right">{t('stats.resolved')}</TableHead>
          {shownProjects.map(p => <TableHead key={p} className="text-right">{PROJECT_NAME[p]}</TableHead>)}
          <TableHead className="text-right">{t('stats.avg')}</TableHead>
          <TableHead className="text-right">{t('stats.median')}</TableHead>
          <TableHead className="text-right">{t('stats.resMetShort')}</TableHead>
          <TableHead className="text-right">{t('stats.openNow')}</TableHead>
          <TableHead className="text-right">{t('stats.labor')}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{people.map(p => {
          return <TableRow key={p.id}>
            <TableCell className="max-w-48 truncate font-medium" title={p.name}>{p.name}</TableCell>
            <TableCell className="text-right">{n(p.resolved)}</TableCell>
            {shownProjects.map(pr => <TableCell key={pr} className="text-right text-muted-foreground">{n(resolvedBy(p.id, pr))}</TableCell>)}
            <TableCell className="text-right" title={t('stats.timed', { n: p.timed })}>{hours(p.avgMinutes)}</TableCell>
            <TableCell className="text-right">{hours(p.medianMinutes)}</TableCell>
            <TableCell className="text-right">{pct(p.resolutionMet)}</TableCell>
            <TableCell className="text-right">{n(rows.filter(r => r.open && assigneeKey(r) === p.id).length)}</TableCell>
            <TableCell className="text-right">{n(Math.round(p.laborHours * 10) / 10)}</TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </Panel>

    <div className="grid gap-5 xl:grid-cols-2">
      {/* 6. Resolved per person, stacked by system */}
      <Panel title={t('stats.personChart')} hint={formatMonth(month, locale)}>
        <div className="p-3" style={{ height: 40 + Math.max(perPerson.length, 1) * 30 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={perPerson} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--border)" horizontal={false} />
              <XAxis type="number" {...axis} allowDecimals={false} />
              <YAxis type="category" dataKey="name" {...axis} width={130} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} />
              {shownProjects.map(p => <Bar key={p} dataKey={p} name={PROJECT_NAME[p]} stackId="p" fill={COLOR[p]} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      {/* 7. Daily created vs resolved */}
      <Panel title={t('stats.daily')} hint={formatMonth(month, locale)}>
        <div className="h-64 p-3">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="day" {...axis} interval={1} />
              <YAxis {...axis} allowDecimals={false} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="created" name={t('stats.created')} fill="var(--chart-1)" radius={[2, 2, 0, 0]} />
              <Bar dataKey="resolved" name={t('stats.resolved')} fill="var(--chart-3)" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
    </div>

    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {/* 8. By request type */}
      <Panel title={t('stats.byType')} hint={t('stats.createdIn', { month: formatMonth(month, locale) })}>
        <Donut rows={breakdown(rows, month, r => r.type, '—').map(s => [s.name, s.created])} other={t('stats.other')} format={n} />
      </Panel>
      {/* 9. By priority */}
      <Panel title={t('stats.byPriority')} hint={t('stats.createdIn', { month: formatMonth(month, locale) })}>
        <Donut rows={breakdown(rows, month, r => r.priority, '—').map(s => [s.name, s.created])} other={t('stats.other')} format={n} />
      </Panel>
      {/* 11. Open right now, by status */}
      <Panel title={t('stats.openByStatus')} hint={t('stats.openByStatusHint')}>
        <Donut rows={openNow.map(s => [s.status, s.total])} other={t('stats.other')} format={n} />
      </Panel>
    </div>

    {/* 10. By module (Jira "System" field) */}
    <Panel title={t('stats.byModule')} hint={t('stats.byModuleHint')}>
      {(() => {
        const modules = breakdown(rows, month, r => r.system, t('stats.noModule')).slice(0, 15);
        return <div className="p-3" style={{ height: 50 + Math.max(modules.length, 1) * 28 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={modules} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barGap={2}>
              <CartesianGrid stroke="var(--border)" horizontal={false} />
              <XAxis type="number" {...axis} allowDecimals={false} />
              <YAxis type="category" dataKey="name" {...axis} width={130} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="created" name={t('stats.created')} fill="var(--chart-1)" radius={[0, 3, 3, 0]} />
              <Bar dataKey="resolved" name={t('stats.resolved')} fill="var(--chart-3)" radius={[0, 3, 3, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>;
      })()}
    </Panel>

    {/* 12. Person × month heatmap of resolved tickets */}
    <Panel title={t('stats.heat')} hint={t('stats.heatHint')}>
      <Table className="tabular-nums">
        <TableHeader><TableRow>
          <TableHead>{t('stats.person')}</TableHead>
          {MONTHS.map(m => <TableHead key={m} className={cn('px-1 text-center', m === month && 'text-foreground')}>{short(m)}</TableHead>)}
          <TableHead className="text-right">{t('stats.total')}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{heat.map(p => <TableRow key={p.id}>
          <TableCell className="max-w-40 truncate" title={p.name}>{p.name}</TableCell>
          {p.counts.map((c, i) => <TableCell key={MONTHS[i]} className="px-1 py-1">
            <span className={cn('flex h-7 items-center justify-center rounded text-xs', c / heatMax > 0.55 && 'text-white')}
              style={{ background: c ? `color-mix(in oklab, var(--chart-1) ${Math.round(15 + 85 * c / heatMax)}%, transparent)` : undefined }}>{c || ''}</span>
          </TableCell>)}
          <TableCell className="text-right font-medium">{n(p.counts.reduce((a, b) => a + b, 0))}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </Panel>

    <p className="max-w-prose text-xs leading-5 text-muted-foreground">{t('stats.note', { n: n(data.rows.length) })}</p>
  </div>;
}
