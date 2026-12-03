import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, FileText, Folder, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useI18n } from '@/shared/i18n';
import { formatDate, formatMonth } from '@/shared/utils/format';
import { deleteSupportFile, fetchSupportFiles, supportFileUrl, type SupportFile } from '@/shared/utils/report-requests';
import { SupportReportForm } from './SupportReportForm';

/** client → period → files, in the server's order (newest period first). */
function folders(files: SupportFile[]) {
  const tree = new Map<string, Map<string, SupportFile[]>>();
  for (const f of files) {
    let periods = tree.get(f.client);
    if (!periods) tree.set(f.client, periods = new Map());
    const key = f.from === f.to ? f.from : `${f.from}|${f.to}`;
    periods.set(key, [...(periods.get(key) ?? []), f]);
  }
  return tree;
}

export function SupportReportsPage() {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const { data: files, error, isLoading } = useQuery({ queryKey: ['support-files'], queryFn: () => fetchSupportFiles() });
  const [selected, setSelected] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const open = files?.find(f => f.id === selected) ?? null;
  const url = open && supportFileUrl(open);
  const period = (key: string) => key.split('|').map(m => formatMonth(m, locale)).join(' – ');

  async function created(id: number) {
    await queryClient.invalidateQueries({ queryKey: ['support-files'] });
    setSelected(id);
  }
  async function remove(file: SupportFile) {
    if (!window.confirm(t('support.confirmDelete').replace('{name}', file.filename))) return;
    setProblem(null);
    try {
      await deleteSupportFile(file.id);
      if (selected === file.id) setSelected(null);
      await queryClient.invalidateQueries({ queryKey: ['support-files'] });
    } catch { setProblem(t('state.error')); }
  }

  return <div className="space-y-6">
    <div><h1 className="text-2xl font-semibold">{t('nav.supportReports')}</h1><p className="mt-2 max-w-prose text-sm text-muted-foreground">{t('support.description')}</p></div>
    <SupportReportForm onCreated={id => void created(id)} />
    <section className="grid gap-4 lg:grid-cols-[minmax(240px,300px)_1fr]">
      <nav aria-label={t('support.folder')} className="rounded-lg border bg-card p-3">
        <h2 className="mb-2 flex items-center gap-2 px-1 font-semibold"><Folder className="size-4 text-primary" aria-hidden />{t('support.folder')}</h2>
        {isLoading && <p className="px-1 text-sm text-muted-foreground">{t('state.loading')}</p>}
        {error && <p role="alert" className="px-1 text-sm text-destructive">{t('state.error')}</p>}
        {files?.length === 0 && <p className="px-1 text-sm text-muted-foreground">{t('support.emptyFolder')}</p>}
        {problem && <p role="alert" className="px-1 text-sm text-destructive">{problem}</p>}
        {[...folders(files ?? [])].map(([client, periods]) => <details key={client} open className="group">
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md px-1 text-sm font-medium hover:bg-accent">
            <Folder className="size-4 fill-primary/20 text-primary" aria-hidden />{client}
          </summary>
          {[...periods].map(([key, list]) => <details key={key} open className="ml-3 border-l pl-2">
            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md px-1 text-sm hover:bg-accent">
              <Folder className="size-4 text-muted-foreground" aria-hidden />{period(key)}<span className="ml-auto text-xs tabular-nums text-muted-foreground">{list.length}</span>
            </summary>
            <ul className="ml-3 border-l pl-2">{list.map(f => <li key={f.id} className="group/file flex items-center">
              <button type="button" aria-current={f.id === selected || undefined} onClick={() => setSelected(f.id)}
                className={cn('flex min-h-9 flex-1 items-center gap-2 rounded-md px-1 text-left text-sm hover:bg-accent', f.id === selected && 'bg-accent font-medium')}>
                <FileText className="size-4 shrink-0 text-destructive" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{f.group}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{formatDate(f.savedAt, locale)}</span>
              </button>
              <Button variant="ghost" size="icon" className="size-8 opacity-60 hover:opacity-100" aria-label={`${t('support.delete')} ${f.filename}`} onClick={() => void remove(f)}><Trash2 className="size-4" aria-hidden /></Button>
            </li>)}</ul>
          </details>)}
        </details>)}
      </nav>
      <div className="min-w-0 rounded-lg border bg-card">
        {open && url ? <>
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <div className="min-w-0 flex-1"><p className="truncate font-medium">{open.filename}</p><p className="text-xs text-muted-foreground">{open.client} · {formatDate(open.savedAt, locale)}</p></div>
            <Button asChild variant="outline" className="min-h-10"><a href={url} target="_blank" rel="noreferrer"><ExternalLink className="size-4" aria-hidden />{t('support.newTab')}</a></Button>
            <Button asChild className="min-h-10"><a href={url} download={open.filename}><Download className="size-4" aria-hidden />{t('support.download')}</a></Button>
          </div>
          {/* The browser's own PDF viewer: zoom, page nav and print come free. */}
          <iframe key={url} title={open.filename} src={url} className="h-[80vh] w-full rounded-b-lg bg-white" />
        </> : <div className="flex h-64 flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground lg:h-full lg:min-h-96">
          <FileText className="size-10 opacity-40" aria-hidden /><p className="text-sm">{t('support.pick')}</p>
        </div>}
      </div>
    </section>
  </div>;
}
