import { useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, FileText, Sheet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useI18n } from '@/shared/i18n';
import { createSupportReport, fetchSupportConfigs, fetchSupportJira, fetchSupportPeriod, periodAfterUpload, supportErrorText } from '@/shared/utils/report-requests';

const MAX_UPLOAD = 4 * 1024 * 1024; // the server's limit, checked here so a big file fails before it uploads

function save({ blob, filename }: { blob: Blob; filename: string }) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  // Revoking in the same tick can cancel the save in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Step({ n, done, title, hint, children }: { n: number; done: boolean; title: string; hint: string; children: ReactNode }) {
  return <li className="flex flex-col gap-3 p-4 max-lg:not-first:border-t lg:not-first:border-l">
    <div className="flex items-start gap-3">
      <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors',
        done ? 'bg-healthy text-white' : 'bg-secondary text-secondary-foreground')} aria-hidden>{done ? <Check className="size-3.5" /> : n}</span>
      <div><h3 className="text-sm font-semibold">{title}</h3><p className="mt-0.5 text-xs leading-5 text-muted-foreground">{hint}</p></div>
    </div>
    {children}
  </li>;
}

/** Jira pull → staff fill the manual columns in Excel → upload → one PDF per group, filed on the server. */
export function SupportReportForm({ onCreated }: { onCreated: (id: number) => void }) {
  const { t } = useI18n();
  const { data: configs, error: configError } = useQuery({ queryKey: ['support-configs'], queryFn: () => fetchSupportConfigs() });
  const [file, setFile] = useState<File | null>(null);
  const latest = useRef<File | null>(null);
  const [configId, setConfigId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<'period' | 'jira' | number | null>(null);
  const [pulled, setPulled] = useState('');
  const [error, setError] = useState<string | null>(null);
  const config = configs?.find(c => c.id === configId) ?? configs?.[0];
  const reason = (e: unknown) => supportErrorText(e, { invalid: t('support.invalid'), tooLarge: t('support.tooLarge'), expired: t('auth.expired'), generic: t('state.error') });

  async function pick(next: File | null) {
    latest.current = next;
    setFile(next); setError(null);
    if (!next) return;
    if (next.size > MAX_UPLOAD) {
      setFile(null);
      setError(t('support.tooLarge'));
      return;
    }
    setBusy('period');
    try {
      const period = await fetchSupportPeriod(next);
      if (latest.current === next) {
        const kept = periodAfterUpload({ from, to }, period);
        setFrom(kept.from); setTo(kept.to);
      }
    } catch (e) {
      if (latest.current === next) setError(reason(e));
    } finally {
      if (latest.current === next) setBusy(null);
    }
  }
  async function create(group: number) {
    if (!file || !config) return;
    setBusy(group); setError(null);
    try { onCreated(await createSupportReport(file, { config: config.id, from, to, group })); }
    catch (e) { setError(reason(e)); }
    finally { setBusy(null); }
  }
  async function pullJira() {
    if (!config) return;
    setBusy('jira'); setError(null);
    try {
      save(await fetchSupportJira({ config: config.id, from, to }));
      setPulled(`${config.id}|${from}|${to}`);
    }
    catch (e) { setError(reason(e)); }
    finally { setBusy(null); }
  }

  const label = 'space-y-1 text-sm font-medium';
  const period = Boolean(from && to && from <= to);
  if (configError) return <p role="alert" className="rounded-lg border bg-card p-4 text-sm">{t('state.error')}</p>;
  if (configs?.length === 0) return <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">{t('support.noConfigs')}</p>;
  const wasPulled = config !== undefined && pulled === `${config.id}|${from}|${to}`;
  return <section className="rounded-lg border bg-card" aria-busy={busy !== null}>
    <h2 className="border-b px-4 py-3 font-semibold">{t('support.new')}</h2>
    <ol className="grid lg:grid-cols-3">
      <Step n={1} done={period} title={t('support.step1')} hint={t('support.step1Hint')}>
        <label className={label}><span>{t('support.config')}</span>
          <select className="h-11 w-full rounded-md border border-input bg-transparent px-3 text-sm" disabled={!configs || busy !== null} value={config?.id ?? ''} onChange={e => setConfigId(e.target.value)}>
            {!configs && <option value="">{t('state.loading')}</option>}
            {configs?.map(c => <option key={c.id} value={c.id}>{c.client}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-2">
          <label className={label}><span>{t('support.from')}</span><Input className="h-11" type="month" required disabled={busy !== null} value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label className={label}><span>{t('support.to')}</span><Input className="h-11" type="month" required min={from} disabled={busy !== null} value={to} onChange={e => setTo(e.target.value)} /></label>
        </div>
      </Step>
      <Step n={2} done={wasPulled} title={t('support.step2')} hint={t(wasPulled ? 'support.pulled' : config?.jira ? 'support.jiraHint' : 'support.noJira')}>
        <Button className="mt-auto min-h-11" variant="outline" disabled={!(config?.jira && period && busy === null)} aria-busy={busy === 'jira'} onClick={() => void pullJira()}><Sheet className="size-4" aria-hidden />{t('support.jira')}</Button>
      </Step>
      <Step n={3} done={file !== null && busy !== 'period' && !error} title={t('support.step3')} hint={t('support.step3Hint')}>
        <label className={label}><span>{t('support.file')}</span><Input className="h-11" type="file" accept=".xlsx,.csv" disabled={busy !== null && busy !== 'period'} onChange={e => void pick(e.target.files?.[0] ?? null)} /></label>
        <div className="mt-auto flex flex-wrap gap-2">{config?.groups.map((name, i) =>
          <Button key={i} className="min-h-11" disabled={!(file && period && busy === null)} aria-busy={busy === i} onClick={() => void create(i)}><FileText className="size-4" aria-hidden />{name}</Button>)}</div>
      </Step>
    </ol>
    {error && <p role="alert" className="border-t px-4 py-3 text-sm text-destructive">{error}</p>}
  </section>;
}
