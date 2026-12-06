import { useMemo, type ReactElement, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { StatRow } from '@backend/monthly-report/jira-stats.ts';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { Empty, Failed, Panel, Segmented, useParamState } from '@/shared/components/controls';
import { useI18n } from '@/shared/i18n';
import { currentMonth, formatMonth, formatNumber, formatPercent, shiftMonth, ubDate, ubMonth, ubTime } from '@/shared/utils/format';
import { fetchStats } from '@/shared/utils/report-requests';
import { breakdown, credit, PROJECTS, summarize, type Project } from './stats';

const COLOR: Record<Project, string> = { DC: 'var(--chart-1)', SHT: 'var(--chart-2)', APUT: 'var(--chart-3)' };
const PALETTE = Array.from({ length: 8 }, (_, i) => `var(--chart-${i + 1})`);
/** Service desk admins: present on most tickets, so faded to keep the developers in front. */
const ADMIN = 'color-mix(in oklab, var(--muted-foreground) 35%, transparent)';
const axis = { tick: { fontSize: 11, fill: 'var(--muted-foreground)' }, tickLine: false, axisLine: false } as const;
const tooltipStyle = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--popover-foreground)', fontSize: 12 };
const toHours = (min: number | null) => (min === null ? null : Math.round(min / 6) / 10);
const tenth = (v: number) => Math.round(v * 10) / 10;
/** January carries the year so the 12-month axis shows where it turns over. */
const short = (m: string) => (m.endsWith('-01') ? m.slice(0, 4) : String(Number(m.slice(5))));

/** A fixed-height chart box that screen readers announce by its label. */
function Chart({ label, height, children }: { label: string; height: number; children: ReactElement }) {
  return <div role="img" aria-label={label} className="p-3" style={{ height }}>
    <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
  </div>;
}

/** A donut with its legend beside it; past 7 slices the rest merge into one "other" slice. */
function Donut({ label, rows, other, empty, format, colors = {} }: {
  label: string; rows: [string, number][]; other: string; empty: string; format: (v: number) => string; colors?: Record<string, string>;
}) {
  // Two people (or Jira values) with one display name share a slice rather than overwrite each other.
  const merged = new Map<string, number>();
  for (const [name, v] of rows) if (v > 0) merged.set(name, (merged.get(name) ?? 0) + v);
  const sorted = [...merged].sort((a, b) => b[1] - a[1]);
  const rest = sorted.slice(7).reduce((sum, [, v]) => sum + v, 0);
  // A Jira value may itself be called like the "other" slice; the Map adds them into one slice.
  const slices = new Map(sorted.slice(0, 7));
  if (rest) slices.set(other, (slices.get(other) ?? 0) + rest);
  const data = [...slices].map(([name, value], i) => ({ name, value, fill: colors[name] ?? PALETTE[i % PALETTE.length] }));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  if (!total) return <Empty>{empty}</Empty>;
  return <div className="grid items-center gap-4 p-4 sm:grid-cols-[120px_minmax(0,1fr)]">
    <div role="img" aria-label={`${label}: ${data.map(d => `${d.name} ${format(d.value)}`).join(', ')}`} className="relative mx-auto size-[120px]">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="64%" outerRadius="100%" paddingAngle={data.length > 1 ? 1.5 : 0} stroke="none" startAngle={90} endAngle={-270} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => format(Number(v))} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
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

/** Every slice the page draws, computed once per data/project/month instead of on every render. */
function slice(all: StatRow[], project: Project | null, month: string, months: string[], unassigned: string, noModule: string) {
  const rows = project ? all.filter(r => r.project === project) : all;
  const shown = project ? [project] : [...PROJECTS];
  const byProject = new Map(PROJECTS.map(p => [p, rows.filter(r => r.project === p)]));
  const credited = credit(rows, unassigned);
  const who = new Map(credited.map(r => [r.person.id, r.person]));
  const resolvedIn = (r: StatRow, m: string) => r.resolved !== null && ubMonth(r.resolved) === m;

  const trend = months.map(m => ({
    month: m, label: short(m), resolved: summarize(rows, m).resolved,
    ...Object.fromEntries(PROJECTS.map(p => [p, byProject.get(p)!.filter(r => ubMonth(r.created) === m).length])),
    ...Object.fromEntries(PROJECTS.map(p => [`h${p}`, toHours(summarize(byProject.get(p)!, m).avgMinutes)])),
  }));
  const perSystem = shown.map(p => ({ project: p, ...summarize(byProject.get(p)!, month) }));
  // Service desk admins sit on most tickets, so they go last and are drawn faded.
  const people = breakdown(credited, month, r => r.person.id, 'unassigned').map(p => ({
    ...p, id: p.name, name: who.get(p.name)!.name, admin: who.get(p.name)!.admin,
    openNow: credited.filter(r => r.open && r.person.id === p.name).length,
    perProject: Object.fromEntries(PROJECTS.map(pr => [pr, credited.filter(r => r.project === pr && r.person.id === p.name && resolvedIn(r, month)).length])),
  })).sort((a, b) => Number(a.admin) - Number(b.admin));
  const daysIn = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  const days = Array.from({ length: daysIn }, (_, i) => ({ day: String(i + 1), created: 0, resolved: 0 }));
  for (const r of rows) {
    const c = ubDate(r.created);
    if (c.startsWith(month)) days[+c.slice(8) - 1].created++;
    const d = r.resolved && ubDate(r.resolved);
    if (d && d.startsWith(month)) days[+d.slice(8) - 1].resolved++;
  }
  const openNow = [...Map.groupBy(rows.filter(r => r.open), r => r.status)].map(([status, list]) => [status, list.length] as [string, number]);
  const heat = [...Map.groupBy(credited.filter(r => r.resolved), r => r.person.id)].map(([id, list]) => ({
    id, name: who.get(id)!.name, admin: who.get(id)!.admin, counts: months.map(m => list.filter(r => resolvedIn(r, m)).length),
  })).map(p => ({ ...p, total: p.counts.reduce((a, b) => a + b, 0) })).filter(p => p.total > 0)
    .sort((a, b) => Number(a.admin) - Number(b.admin) || b.total - a.total);
  return {
    rows, shown, trend, perSystem, people, days, openNow, heat,
    heatMax: Math.max(1, ...heat.flatMap(p => p.counts)),
    now: summarize(rows, month),
    before: summarize(rows, shiftMonth(month, -1)),
    types: breakdown(rows, month, r => r.type, '—').map(s => [s.name, s.created] as [string, number]),
    priorities: breakdown(rows, month, r => r.priority, '—').map(s => [s.name, s.created] as [string, number]),
    modules: breakdown(rows, month, r => r.system, noModule),
  };
}

export function DashboardPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const [params, set] = useParamState();
  const latest = currentMonth();
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => shiftMonth(latest, i - 11)), [latest]);
  const month = months.find(m => m === params.get('month')) ?? latest;
  const project = PROJECTS.find(p => p === params.get('project')) ?? null;
  const { data, error, isLoading, isFetching } = useQuery({ queryKey: ['jira-stats'], queryFn: () => fetchStats(), staleTime: 10 * 60_000 });
  const refresh = useMutation({ mutationFn: () => fetchStats(true), onSuccess: result => queryClient.setQueryData(['jira-stats'], result) });
  const unassigned = t('stats.unassigned');
  const noModule = t('stats.noModule');
  const view = useMemo(() => data && slice(data.rows, project, month, months, unassigned, noModule), [data, project, month, months, unassigned, noModule]);

  const n = (v: number) => formatNumber(v, locale);
  const pct = (v: number | null) => (v === null ? '—' : formatPercent(v, locale));
  const hours = (min: number | null) => (min === null ? '—' : `${formatNumber(toHours(min)!, locale)} ${t('stats.h')}`);
  const name = (p: Project) => t(`project.${p}`);
  const monthName = formatMonth(month, locale);

  if (error && !data) return <div className="rounded-lg border bg-card">
    <Failed message={t('stats.error')} retry={t('state.retry')} onRetry={() => void queryClient.invalidateQueries({ queryKey: ['jira-stats'] })} />
  </div>;
  if (isLoading || !data || !view) return <div role="status" className="space-y-3">
    <p className="text-sm text-muted-foreground">{t('stats.loading')}</p>
    <div className="h-20 animate-pulse rounded-lg bg-border" />
    <div className="grid gap-5 xl:grid-cols-2"><div className="h-72 animate-pulse rounded-lg bg-border" /><div className="h-72 animate-pulse rounded-lg bg-border" /></div>
  </div>;

  const { now, before } = view;
  const busy = isFetching || refresh.isPending;
  const kpis: [string, string, number | null, boolean | null][] = [
    [t('stats.created'), n(now.created), now.created - before.created, null],
    [t('stats.resolved'), n(now.resolved), now.resolved - before.resolved, false],
    [t('stats.openAtEnd'), n(now.openAtEnd), now.openAtEnd - before.openAtEnd, true],
    [t('stats.avgHours'), hours(now.avgMinutes), null, null],
    [t('stats.frMet'), pct(now.firstResponseMet), null, null],
    [t('stats.resMet'), pct(now.resolutionMet), null, null],
    [t('stats.resBreaches'), n(now.resolutionBreaches), now.resolutionBreaches - before.resolutionBreaches, true],
    [t('stats.labor'), n(tenth(now.laborHours)), null, null],
  ];

  // One table shape for systems and modules: the same numbers per row, only the first column differs.
  const summaryTable = (first: string, rows: (ReturnType<typeof summarize> & { id: string; label: ReactNode })[]) => <Table className="tabular-nums">
    <TableHeader><TableRow>
      <TableHead>{first}</TableHead>
      <TableHead className="text-right">{t('stats.created')}</TableHead>
      <TableHead className="text-right">{t('stats.resolved')}</TableHead>
      <TableHead className="text-right">{t('stats.openAtEnd')}</TableHead>
      <TableHead className="text-right">{t('stats.avg')}</TableHead>
      <TableHead className="text-right">{t('stats.median')}</TableHead>
      <TableHead className="text-right">{t('stats.frMetShort')}</TableHead>
      <TableHead className="text-right">{t('stats.resMetShort')}</TableHead>
      <TableHead className="text-right">{t('stats.labor')}</TableHead>
    </TableRow></TableHeader>
    <TableBody>{rows.map(s => <TableRow key={s.id}>
      <TableCell className="max-w-56 truncate">{s.label}</TableCell>
      <TableCell className="text-right">{n(s.created)}</TableCell>
      <TableCell className="text-right">{n(s.resolved)}</TableCell>
      <TableCell className="text-right">{n(s.openAtEnd)}</TableCell>
      <TableCell className="text-right" title={t('stats.timed', { n: s.timed })}>{hours(s.avgMinutes)}</TableCell>
      <TableCell className="text-right">{hours(s.medianMinutes)}</TableCell>
      <TableCell className="text-right">{pct(s.firstResponseMet)}</TableCell>
      <TableCell className="text-right">{pct(s.resolutionMet)}</TableCell>
      <TableCell className="text-right">{n(tenth(s.laborHours))}</TableCell>
    </TableRow>)}</TableBody>
  </Table>;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center rounded-md border bg-background">
        <Button variant="ghost" size="icon" className="size-10" aria-label={t('dash.prev')} disabled={month === months[0]} onClick={() => set({ month: shiftMonth(month, -1) })}><ChevronLeft /></Button>
        <select aria-label={t('dash.month')} value={month} onChange={e => set({ month: e.target.value })} className="h-10 bg-transparent px-1 text-sm outline-none">
          {[...months].reverse().map(m => <option key={m} value={m}>{formatMonth(m, locale)}</option>)}
        </select>
        <Button variant="ghost" size="icon" className="size-10" aria-label={t('dash.next')} disabled={month === latest} onClick={() => set({ month: shiftMonth(month, 1) })}><ChevronRight /></Button>
      </div>
      <Segmented label={t('stats.project')} options={[null, ...PROJECTS]} value={project} onChange={p => set({ project: p })} render={p => (p ? name(p) : t('stats.allProjects'))} />
      <Button variant="ghost" className="h-10" onClick={() => refresh.mutate()} disabled={busy}>
        <RefreshCw className={cn(busy && 'animate-spin')} aria-hidden />{t('dash.refresh')}
      </Button>
      <span className="text-xs text-muted-foreground">{t('stats.fetchedAt', { time: ubTime(data.fetchedAt) })}</span>
    </div>
    {(refresh.isError || error) && <p role="alert" className="text-sm text-breached">{t('stats.error')}</p>}

    <p className="max-w-4xl text-xl leading-snug font-medium text-balance">
      {t('stats.verdict', { month: monthName, scope: project ? name(project) : t('stats.threeSystems'), created: n(now.created), resolved: n(now.resolved), open: n(now.openAtEnd) })}
      {now.avgMinutes !== null && ` ${t('stats.verdictHours', { hours: hours(now.avgMinutes) })}`}
    </p>

    {/* gap-px over a border-colored grid draws the cell dividers; 8 tiles fill 2, 4 and 8 columns with no hole. */}
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4 2xl:grid-cols-8">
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
      <Panel title={t('stats.trendTitle')} hint={t('stats.trendHint')}>
        <Chart label={t('stats.trendTitle')} height={256}>
          <ComposedChart data={view.trend} margin={{ top: 8, right: 8, bottom: 0, left: -20 }} className="cursor-pointer"
            onClick={e => { const m = view.trend[Number(e?.activeTooltipIndex)]?.month; if (m) set({ month: m }); }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" {...axis} interval={0} />
            <YAxis {...axis} allowDecimals={false} />
            <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} labelFormatter={(_, p) => formatMonth(String(p?.[0]?.payload?.month ?? month), locale)} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {view.shown.map(p => <Bar key={p} dataKey={p} name={name(p)} stackId="c" fill={COLOR[p]} />)}
            <Line dataKey="resolved" name={t('stats.resolved')} stroke="var(--foreground)" strokeWidth={2} dot={{ r: 2 }} />
          </ComposedChart>
        </Chart>
      </Panel>
      <Panel title={t('stats.hoursTitle')} hint={t('stats.hoursHint')}>
        <Chart label={t('stats.hoursTitle')} height={256}>
          <LineChart data={view.trend} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" {...axis} interval={0} />
            <YAxis {...axis} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(_, p) => formatMonth(String(p?.[0]?.payload?.month ?? month), locale)} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {view.shown.map(p => <Line key={p} dataKey={`h${p}`} name={name(p)} stroke={COLOR[p]} strokeWidth={2} dot={{ r: 2 }} connectNulls unit={` ${t('stats.h')}`} />)}
          </LineChart>
        </Chart>
      </Panel>
    </div>

    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      <Panel title={t('stats.share')} hint={t('stats.createdIn', { month: monthName })}>
        <Donut label={t('stats.share')} rows={view.perSystem.map(s => [name(s.project), s.created])} other={t('stats.other')} empty={t('stats.empty')} format={n}
          colors={Object.fromEntries(PROJECTS.map(p => [name(p), COLOR[p]]))} />
      </Panel>
      <Panel title={t('stats.personShare')} hint={t('stats.personShareHint', { month: monthName, n: n(now.resolved) })}>
        {(() => {
          // Shares of the month's resolved tickets, not of each other: one ticket has several participants, so they can sum past 100%.
          const ranked = view.people.filter(p => p.resolved > 0).sort((a, b) => Number(a.admin) - Number(b.admin) || b.resolved - a.resolved);
          if (!now.resolved || !ranked.length) return <Empty>{t('stats.empty')}</Empty>;
          return <ul className="space-y-2 p-4 text-[13px]">
            {ranked.slice(0, 8).map(p => <li key={p.id} className={cn('space-y-1', p.admin && 'text-muted-foreground')}>
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
                <span className="tabular-nums">{n(p.resolved)}</span>
                <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(p.resolved / now.resolved * 100)}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, p.resolved / now.resolved * 100)}%`, background: p.admin ? ADMIN : 'var(--chart-1)' }} />
              </div>
            </li>)}
            {ranked.length > 8 && <li className="text-xs text-muted-foreground">{t('stats.morePeople', { n: ranked.length - 8 })}</li>}
          </ul>;
        })()}
      </Panel>
      <Panel title={t('stats.slaTitle')} hint={t('stats.slaHint')}>
        <Chart label={t('stats.slaTitle')} height={182}>
          <BarChart data={view.perSystem.map(s => ({
            name: name(s.project),
            fr: s.firstResponseMet === null ? null : tenth(s.firstResponseMet * 100),
            res: s.resolutionMet === null ? null : tenth(s.resolutionMet * 100),
          }))} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="name" {...axis} />
            <YAxis {...axis} domain={[0, 100]} unit="%" />
            <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} formatter={(v) => (v === null || v === undefined ? '—' : `${v}%`)} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="fr" name={t('stats.frMetShort')} fill="var(--chart-6)" radius={[3, 3, 0, 0]} />
            <Bar dataKey="res" name={t('stats.resMetShort')} fill="var(--chart-4)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </Chart>
      </Panel>
    </div>

    <Panel title={t('stats.bySystem')} hint={monthName}>
      {summaryTable(t('stats.system'), view.perSystem.map(s => ({ ...s, id: s.project,
        label: <span className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: COLOR[s.project] }} aria-hidden />{name(s.project)}</span> })))}
    </Panel>

    <Panel title={t('stats.byPerson')} hint={t('stats.byPersonHint')}>
      {view.people.length === 0 ? <Empty>{t('stats.empty')}</Empty> : <Table className="tabular-nums">
        <TableHeader><TableRow>
          <TableHead>{t('stats.person')}</TableHead>
          <TableHead className="text-right">{t('stats.resolved')}</TableHead>
          {view.shown.map(p => <TableHead key={p} className="text-right">{name(p)}</TableHead>)}
          <TableHead className="text-right">{t('stats.avg')}</TableHead>
          <TableHead className="text-right">{t('stats.median')}</TableHead>
          <TableHead className="text-right">{t('stats.resMetShort')}</TableHead>
          <TableHead className="text-right">{t('stats.openNow')}</TableHead>
          <TableHead className="text-right">{t('stats.labor')}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{view.people.map(p => <TableRow key={p.id} className={cn(p.admin && 'text-muted-foreground opacity-60')}>
          <TableCell className="max-w-48 truncate font-medium" title={p.name}>{p.name}{p.admin && <span className="ml-1.5 text-xs font-normal">· {t('stats.admin')}</span>}</TableCell>
          <TableCell className="text-right">{n(p.resolved)}</TableCell>
          {view.shown.map(pr => <TableCell key={pr} className="text-right text-muted-foreground">{n(p.perProject[pr])}</TableCell>)}
          <TableCell className="text-right" title={t('stats.timed', { n: p.timed })}>{hours(p.avgMinutes)}</TableCell>
          <TableCell className="text-right">{hours(p.medianMinutes)}</TableCell>
          <TableCell className="text-right">{pct(p.resolutionMet)}</TableCell>
          <TableCell className="text-right">{n(p.openNow)}</TableCell>
          <TableCell className="text-right">{n(tenth(p.laborHours))}</TableCell>
        </TableRow>)}</TableBody>
      </Table>}
    </Panel>

    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title={t('stats.personChart')} hint={monthName}>
        {(() => {
          const resolvers = view.people.filter(p => p.resolved > 0).map(p => ({ name: p.name, admin: p.admin, ...p.perProject }));
          return resolvers.length === 0 ? <Empty>{t('stats.empty')}</Empty> : <Chart label={t('stats.personChart')} height={40 + resolvers.length * 30}>
            <BarChart data={resolvers} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--border)" horizontal={false} />
              <XAxis type="number" {...axis} allowDecimals={false} />
              <YAxis type="category" dataKey="name" {...axis} width={130} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} />
              {view.shown.map(p => <Bar key={p} dataKey={p} name={name(p)} stackId="p" fill={COLOR[p]}>
                {resolvers.map(r => <Cell key={r.name} fillOpacity={r.admin ? 0.3 : 1} />)}
              </Bar>)}
            </BarChart>
          </Chart>;
        })()}
      </Panel>
      <Panel title={t('stats.daily')} hint={monthName}>
        {view.days.every(d => !d.created && !d.resolved) ? <Empty>{t('stats.empty')}</Empty> : <Chart label={t('stats.daily')} height={256}>
          <BarChart data={view.days} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="day" {...axis} interval={1} />
            <YAxis {...axis} allowDecimals={false} />
            <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--accent)' }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="created" name={t('stats.created')} fill="var(--chart-1)" radius={[2, 2, 0, 0]} />
            <Bar dataKey="resolved" name={t('stats.resolved')} fill="var(--chart-3)" radius={[2, 2, 0, 0]} />
          </BarChart>
        </Chart>}
      </Panel>
    </div>

    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      <Panel title={t('stats.byType')} hint={t('stats.createdIn', { month: monthName })}>
        <Donut label={t('stats.byType')} rows={view.types} other={t('stats.other')} empty={t('stats.empty')} format={n} />
      </Panel>
      <Panel title={t('stats.byPriority')} hint={t('stats.createdIn', { month: monthName })}>
        <Donut label={t('stats.byPriority')} rows={view.priorities} other={t('stats.other')} empty={t('stats.empty')} format={n} />
      </Panel>
      <Panel title={t('stats.openByStatus')} hint={t('stats.openByStatusHint')}>
        <Donut label={t('stats.openByStatus')} rows={view.openNow} other={t('stats.other')} empty={t('stats.empty')} format={n} />
      </Panel>
    </div>

    <Panel title={t('stats.byModule')} hint={t('stats.byModuleHint')}>
      {view.modules.length === 0 ? <Empty>{t('stats.empty')}</Empty>
        : summaryTable(t('stats.module'), view.modules.map(m => ({ ...m, id: m.name, label: m.name })))}
    </Panel>

    <Panel title={t('stats.heat')} hint={t('stats.heatHint')}>
      {view.heat.length === 0 ? <Empty>{t('stats.empty')}</Empty> : <Table className="tabular-nums">
        <TableHeader><TableRow>
          <TableHead>{t('stats.person')}</TableHead>
          {months.map(m => <TableHead key={m} title={formatMonth(m, locale)} className={cn('px-1 text-center', m === month && 'text-foreground')}>{short(m)}</TableHead>)}
          <TableHead className="text-right">{t('stats.total')}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{view.heat.map(p => <TableRow key={p.id} className={cn(p.admin && 'text-muted-foreground')}>
          <TableCell className="max-w-40 truncate" title={p.name}>{p.name}{p.admin && <span className="ml-1.5 text-xs">· {t('stats.admin')}</span>}</TableCell>
          {p.counts.map((c, i) => <TableCell key={months[i]} className="px-1 py-1">
            <span className={cn('flex h-7 items-center justify-center rounded text-xs', !p.admin && c / view.heatMax > 0.55 && 'text-white')}
              style={{ background: c ? `color-mix(in oklab, ${p.admin ? 'var(--muted-foreground)' : 'var(--chart-1)'} ${Math.round((p.admin ? 8 : 15) + (p.admin ? 30 : 85) * c / view.heatMax)}%, transparent)` : undefined }}>{c || ''}</span>
          </TableCell>)}
          <TableCell className="text-right font-medium">{n(p.total)}</TableCell>
        </TableRow>)}</TableBody>
      </Table>}
    </Panel>

    <p className="max-w-prose text-xs leading-5 text-muted-foreground">{t('stats.note', { n: n(data.rows.length) })}</p>
  </div>;
}
