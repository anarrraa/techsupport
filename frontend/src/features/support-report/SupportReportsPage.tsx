import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Download, ExternalLink, FileText, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useI18n } from '@/shared/i18n';
import { formatDate, formatMonth, ubDate } from '@/shared/utils/format';
import { deleteSupportFile, fetchSupportFiles, supportFileUrl, type SupportFile } from '@/shared/utils/report-requests';
import { Failed } from '@/shared/components/controls';
import { SupportReportForm } from './SupportReportForm';

export function SupportReportsPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const { data: files, error, isLoading, refetch } = useQuery({ queryKey: ['support-files'], queryFn: () => fetchSupportFiles() });
  // The open file lives in the URL, so a reload or a dashboard link lands on it.
  const [params, setParams] = useSearchParams();
  const selected = Number(params.get('file')) || null;
  const select = (id: number | null) => setParams(id ? { file: String(id) } : {}, { replace: true });
  const viewer = useRef<HTMLElement>(null);
  // The viewer sits under the table; bring it into view when a file opens.
  useEffect(() => { if (selected) viewer.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [selected]);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const open = files?.find(f => f.id === selected) ?? null;
  const url = open && supportFileUrl(open);
  const period = (key: string) => key.split('|').map(m => formatMonth(m, locale)).join(' – ');
  const saved = (iso: string) => formatDate(ubDate(iso), locale);

  async function created(id: number) {
    await queryClient.invalidateQueries({ queryKey: ['support-files'] });
    select(id);
  }
  async function remove(file: SupportFile) {
    setProblem(null);
    setConfirming(null);
    try {
      await deleteSupportFile(file.id);
      select(null);
      await queryClient.invalidateQueries({ queryKey: ['support-files'] });
    } catch { setProblem(t('state.error')); }
  }

  return <div className="space-y-5">
    <p className="max-w-prose text-sm text-muted-foreground">{t('support.description')}</p>
    <SupportReportForm onCreated={id => void created(id)} />
    <section aria-label={t('support.folder')} className="overflow-hidden rounded-lg border bg-card">
      <h2 className="border-b px-4 py-3 font-semibold">{t('support.folder')}</h2>
      {isLoading && <p className="p-4 text-sm text-muted-foreground">{t('state.loading')}</p>}
      {error && <Failed message={t('state.error')} retry={t('state.retry')} onRetry={() => void refetch()} />}
      {files?.length === 0 && <p className="p-4 text-sm text-muted-foreground">{t('support.emptyFolder')}</p>}
      {!!files?.length && <Table>
        <TableHeader><TableRow>
          <TableHead>{t('support.config')}</TableHead>
          <TableHead>{t('support.period')}</TableHead>
          <TableHead>{t('support.group')}</TableHead>
          <TableHead>{t('support.savedAt')}</TableHead>
          <TableHead className="text-right"><span className="sr-only">{t('support.download')}</span></TableHead>
        </TableRow></TableHeader>
        <TableBody>{files.map(f => {
          const on = f.id === selected;
          return <TableRow key={f.id} data-state={on ? 'selected' : undefined} className="cursor-pointer" onClick={() => select(f.id)}>
            <TableCell>{f.client}</TableCell>
            <TableCell className="tabular-nums">{period(f.from === f.to ? f.from : `${f.from}|${f.to}`)}</TableCell>
            <TableCell>
              <button type="button" aria-current={on || undefined} onClick={e => { e.stopPropagation(); select(f.id); }}
                className={cn('flex items-center gap-2 text-left', on && 'font-medium text-primary')}>
                <FileText className="size-4 shrink-0" aria-hidden />{f.group}
              </button>
            </TableCell>
            <TableCell className="text-xs tabular-nums text-muted-foreground">{saved(f.savedAt)}</TableCell>
            <TableCell className="text-right" onClick={e => e.stopPropagation()}>
              <Button asChild variant="ghost" size="icon" className="size-8" aria-label={`${t('support.download')} ${f.filename}`}>
                <a href={supportFileUrl(f)} download={f.filename}><Download aria-hidden /></a>
              </Button>
            </TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>}
    </section>
    <section ref={viewer} className="min-w-0 scroll-mt-20 overflow-hidden rounded-lg border bg-card">
        {open && url ? <>
          <div className="flex flex-wrap items-center gap-1 border-b p-2 pl-4">
            <div className="min-w-0 flex-1 py-1"><p className="truncate text-sm font-medium">{open.filename}</p><p className="text-xs text-muted-foreground">{open.client} · {saved(open.savedAt)}</p></div>
            <Button asChild variant="ghost" size="sm" className="h-10"><a href={url} target="_blank" rel="noreferrer"><ExternalLink aria-hidden />{t('support.newTab')}</a></Button>
            <Button asChild variant="ghost" size="sm" className="h-10"><a href={url} download={open.filename}><Download aria-hidden />{t('support.download')}</a></Button>
            <Button variant="ghost" size="sm" className="h-10 text-breached hover:text-breached" aria-expanded={confirming === open.id} onClick={() => setConfirming(open.id)}><Trash2 aria-hidden />{t('support.delete')}</Button>
          </div>
          {confirming === open.id && <div role="alertdialog" aria-label={t('support.delete')} className="flex flex-wrap items-center gap-2 border-b bg-breached/10 px-4 py-2">
            <p className="flex-1 text-sm">{t('support.confirmDelete', { name: open.filename })}</p>
            <Button size="sm" variant="destructive" className="h-9" autoFocus onClick={() => void remove(open)}>{t('support.delete')}</Button>
            <Button size="sm" variant="ghost" className="h-9" onClick={() => setConfirming(null)}>{t('state.cancel')}</Button>
          </div>}
          {problem && <p role="alert" className="border-b px-4 py-2 text-sm text-destructive">{problem}</p>}
          {/* The browser's own PDF viewer: zoom, page nav and print come free. */}
          <iframe key={url} title={open.filename} src={url} className="h-[80vh] w-full bg-white" />
        </> : <div className="flex h-40 flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
          <FileText className="size-10 opacity-30" aria-hidden /><p className="text-sm">{t('support.pick')}</p>
        </div>}
    </section>
  </div>;
}
