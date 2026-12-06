import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleAlert, FileJson, Save, Trash2, UserPlus } from 'lucide-react';
import type { SpaceDraft, SpaceId, SpaceInput, SpacePerson } from '@backend/spaces/spaces.ts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { useI18n } from '@/shared/i18n';
import { formatDate, ubDate, ubTime } from '@/shared/utils/format';
import { fetchMe } from '@/shared/utils/report-requests';
import { fetchSpaces, saveSpace, SpaceRequestError } from '@/shared/utils/spaces-requests';
import { mergeDirectory } from './space-directory';

const LEVELS = ['L2', 'L3', 'L4', 'L5'] as const;
const FIELDS = ['name', 'email', 'jiraAccountId', 'entraObjectId'] as const;
const selectClass = 'min-h-11 min-w-0 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring';

function toInput(space: SpaceDraft): SpaceInput {
  return {
    revision: space.revision, name: space.name, jql: space.jql,
    people: space.people.map(person => ({ ...person })), contacts: { ...space.contacts }, onCall: space.onCall,
  };
}

function errorText(error: unknown, t: ReturnType<typeof useI18n>['t']): string {
  if (!(error instanceof SpaceRequestError)) return t('space.saveError');
  if (error.status === 401) return t('space.expired');
  if (error.status === 403) return t('space.adminOnly');
  if (error.status === 409) return t('space.conflict');
  if (error.status === 413) return t('space.tooLarge');
  if (error.status === 400 && error.message !== 'Space request failed') return `${t('space.invalid')} ${error.message}`;
  return t('space.saveError');
}

export function SpacesPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const role = useQuery({ queryKey: ['me'], queryFn: () => fetchMe(), staleTime: Infinity });
  const canEdit = role.data === null || role.data?.superadmin === true;
  const spaces = useQuery({
    queryKey: ['spaces'], queryFn: () => fetchSpaces(), enabled: canEdit,
    staleTime: Infinity, refetchOnWindowFocus: false, retry: false,
  });
  const [selected, setSelected] = useState<SpaceId>('DC');
  const [dirtySpaces, setDirtySpaces] = useState<Partial<Record<SpaceId, boolean>>>({});
  const onDirty = useCallback((id: SpaceId, dirty: boolean) => setDirtySpaces(previous => previous[id] === dirty ? previous : { ...previous, [id]: dirty }), []);
  const onSaved = useCallback((space: SpaceDraft) => {
    queryClient.setQueryData<SpaceDraft[]>(['spaces'], previous => previous?.map(item => item.id === space.id ? space : item));
  }, [queryClient]);
  const anyDirty = Object.values(dirtySpaces).some(Boolean);
  useEffect(() => {
    if (!anyDirty) return;
    const leave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [anyDirty]);

  if (role.isError || (canEdit && spaces.isError)) {
    const error = role.error ?? spaces.error;
    const forbidden = error instanceof SpaceRequestError && error.status === 403;
    return <div role="alert" className="space-y-3 rounded-lg border bg-card p-5">
      <p>{forbidden ? t('space.adminOnly') : t('space.loadError')}</p>
      <Button variant="outline" className="min-h-11" onClick={() => role.isError ? role.refetch() : spaces.refetch()}>{t('state.retry')}</Button>
    </div>;
  }
  if (role.isPending || (canEdit && spaces.isPending)) return <div role="status" aria-label={t('space.loading')} className="space-y-4">
    <p className="text-sm">{t('space.loading')}</p>
    <div className="h-12 animate-pulse rounded-md bg-border" />
    <div className="h-72 animate-pulse rounded-lg bg-border" />
  </div>;
  if (!canEdit) return <p className="rounded-lg border bg-card p-5">{t('space.adminOnly')}</p>;

  return <div className="space-y-5">
    <p className="max-w-prose text-sm">{t('space.lead')}</p>
    <div className="space-y-1 rounded-lg border bg-card p-4">
      <p className="font-medium">{t('space.pendingTitle')}</p>
      <p className="max-w-prose text-sm">{t('space.pending')}</p>
    </div>
    <nav aria-label={t('space.choose')} className="flex flex-wrap gap-2">
      {spaces.data?.map(space => <Button key={space.id} type="button" variant={space.id === selected ? 'default' : 'outline'} className="min-h-11 max-w-full min-w-0" aria-pressed={space.id === selected} onClick={() => setSelected(space.id)}>
        <span className="truncate">{space.projectKey} · {space.name}</span>
        {dirtySpaces[space.id] && <span aria-label={t('space.edited')}>*</span>}
      </Button>)}
    </nav>
    {anyDirty && <p className="text-sm" role="status">{t('space.unsavedAcross')}</p>}
    {/* Every editor stays mounted while switching spaces so typing is never lost. */}
    {spaces.data?.map(space => <div key={space.id} hidden={selected !== space.id}>
      <SpaceEditor initial={space} onDirty={onDirty} onSaved={onSaved} />
    </div>)}
  </div>;
}

function SpaceEditor({ initial, onDirty, onSaved }: {
  initial: SpaceDraft; onDirty(id: SpaceId, dirty: boolean): void; onSaved(space: SpaceDraft): void;
}) {
  const { t, locale } = useI18n();
  const [baseline, setBaseline] = useState(initial);
  const [input, setInput] = useState(() => toInput(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [reloadConfirm, setReloadConfirm] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [imported, setImported] = useState<string | null>(null);
  const dirty = JSON.stringify(input) !== JSON.stringify(toInput(baseline));
  useEffect(() => onDirty(initial.id, dirty), [initial.id, dirty, onDirty]);
  const prefix = `space-${initial.id}`;
  const readyPeople = input.people.filter(person => person.jiraAccountId && person.entraObjectId).length;
  const fieldLabel = (field: typeof FIELDS[number]) =>
    field === 'name' ? t('space.personName') : field === 'email' ? t('space.email') : field === 'jiraAccountId' ? t('space.jiraId') : t('space.entraId');

  function edit(change: Partial<SpaceInput>) {
    setInput(previous => ({ ...previous, ...change }));
    setSaved(false); setError(null); setReloadConfirm(false);
  }
  function editPerson(handle: string, field: keyof Omit<SpacePerson, 'handle'>, value: string) {
    edit({ people: input.people.map(person => person.handle === handle ? { ...person, [field]: field === 'name' ? value : value || null } : person) });
  }
  async function importDirectory(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 128 * 1024) throw new Error('Directory file exceeds the import limit');
      const merged = mergeDirectory(input, await file.text(), initial.id);
      edit(merged.input);
      setImported(t('space.imported', { n: merged.added }));
    } catch {
      setImported(t('space.importError'));
    }
  }
  function addPerson() {
    const handle = `p-${crypto.randomUUID()}`;
    edit({ people: [...input.people, { handle, name: '', email: null, jiraAccountId: null, entraObjectId: null }] });
    requestAnimationFrame(() => document.getElementById(`${prefix}-${handle}-name`)?.focus());
  }
  function removePerson(handle: string) {
    const clear = (contact: string | null) => contact === handle ? null : contact;
    edit({
      people: input.people.filter(person => person.handle !== handle),
      contacts: { L2: clear(input.contacts.L2), L3: clear(input.contacts.L3), L4: clear(input.contacts.L4), L5: clear(input.contacts.L5) },
      onCall: input.onCall === handle ? null : input.onCall,
    });
    setRemoving(null);
  }
  function accept(space: SpaceDraft) {
    setBaseline(space); setInput(toInput(space)); setReloadConfirm(false); setRemoving(null); onSaved(space);
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null); setSaved(false);
    try { accept(await saveSpace(initial.id, input)); setSaved(true); }
    catch (failure) { setError(errorText(failure, t)); }
    finally { setBusy(false); }
  }
  async function reload() {
    setBusy(true); setError(null); setSaved(false);
    try {
      const current = (await fetchSpaces()).find(space => space.id === initial.id);
      if (!current) throw new Error('Space missing');
      accept(current);
    } catch (failure) { setError(errorText(failure, t)); }
    finally { setBusy(false); }
  }

  return <form onSubmit={save} className="rounded-lg border bg-card p-4 md:p-6" aria-busy={busy} aria-label={`${initial.projectKey} ${t('space.draft')}`}>
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h2 className="break-words text-lg font-semibold">{initial.projectKey} · {baseline.name}</h2>
        <p className="text-sm">{baseline.revision === 0 ? t('space.suggestion') : t('space.savedDraft')}</p>
        {baseline.updatedAt && <p className="text-sm">{t('space.savedAt')}: {formatDate(ubDate(baseline.updatedAt), locale)} {ubTime(baseline.updatedAt)}</p>}
      </div>
      <Badge variant="secondary">{t('space.draft')}</Badge>
    </div>
    {/* min-w-0: a fieldset defaults to min-content width, which would let the people table push the card wider. */}
    <fieldset disabled={busy} className="min-w-0 space-y-7">
      <section className="space-y-4" aria-labelledby={`${prefix}-settings`}>
        <h3 id={`${prefix}-settings`} className="sr-only">{t('space.name')}</h3>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <label className="space-y-1 text-sm font-medium" htmlFor={`${prefix}-name`}>
            <span>{t('space.name')}</span>
            <Input id={`${prefix}-name`} required maxLength={80} className="min-h-11" value={input.name} onChange={event => edit({ name: event.target.value })} />
          </label>
          <div className="space-y-1 text-sm"><p className="font-medium">{t('space.project')}</p><p className="flex min-h-11 items-center font-mono">{initial.projectKey}</p></div>
        </div>
        <label htmlFor={`${prefix}-query`} className="block space-y-1 text-sm font-medium">
          <span>{t('space.query')}</span>
          <textarea id={`${prefix}-query`} required maxLength={4000} rows={4} spellCheck={false} aria-describedby={`${prefix}-query-help`} className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring" value={input.jql} onChange={event => edit({ jql: event.target.value })} />
        </label>
        <p id={`${prefix}-query-help`} className="max-w-prose text-sm">{t('space.queryNote')}</p>
      </section>

      <section className="space-y-4 border-t pt-6" aria-labelledby={`${prefix}-people`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id={`${prefix}-people`} className="font-semibold">{t('space.people')} <span className="font-normal">({input.people.length})</span></h3>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="min-h-11">
              <label className="cursor-pointer">
                <FileJson aria-hidden />{t('space.importJson')}
                <input type="file" accept=".json,application/json" className="sr-only" onChange={event => { void importDirectory(event.target.files?.[0]); event.target.value = ''; }} />
              </label>
            </Button>
            <Button type="button" variant="outline" className="min-h-11" disabled={input.people.length >= 100} onClick={addPerson}>
              <UserPlus aria-hidden />{t('space.add')}
            </Button>
          </div>
        </div>
        {imported !== null && <p role="status" className="rounded-md bg-muted p-3 text-sm">{imported}</p>}
        <p className="max-w-prose text-sm">{t('space.peopleNote')}</p>
        {input.people.length === 0 && <p className="rounded-md bg-muted p-4 text-sm">{t('space.noPeople')}</p>}
        {input.people.length > 0 && <div className="overflow-hidden rounded-md border">
          <Table>
            <TableHeader><TableRow>
              <TableHead className="w-8">#</TableHead>
              {FIELDS.map(field => <TableHead key={field} className="whitespace-normal">{fieldLabel(field)}</TableHead>)}
              <TableHead>{t('space.status')}</TableHead>
              <TableHead className="w-12"><span className="sr-only">{t('space.remove')}</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>{input.people.map((person, index) => <Fragment key={person.handle}>
              <TableRow>
                <TableCell className="text-xs tabular-nums text-muted-foreground">{index + 1}</TableCell>
                {FIELDS.map(field => {
                  const id = `${prefix}-${person.handle}-${field}`;
                  return <TableCell key={field} className="px-1.5 py-1">
                    <label htmlFor={id} className="sr-only">{fieldLabel(field)} {index + 1}</label>
                    <Input id={id} className={cn('h-9', field === 'name' ? 'min-w-32' : 'min-w-36 font-mono text-xs')} type={field === 'email' ? 'email' : 'text'} required={field === 'name'}
                      maxLength={field === 'name' ? 80 : field === 'email' ? 254 : field === 'entraObjectId' ? 36 : 128} value={person[field] ?? ''}
                      onChange={event => editPerson(person.handle, field, event.target.value)} autoComplete="off" spellCheck={false} />
                  </TableCell>;
                })}
                <TableCell className={cn('text-xs', person.jiraAccountId && person.entraObjectId ? 'text-healthy' : 'text-warning')}
                  title={person.jiraAccountId && person.entraObjectId ? t('space.ready') : t('space.incomplete')}>
                  {person.jiraAccountId && person.entraObjectId ? t('space.readyShort') : t('space.incompleteShort')}
                </TableCell>
                <TableCell className="py-1 text-right">
                  <Button type="button" variant="ghost" size="icon" className="size-9 text-muted-foreground hover:text-destructive" aria-label={`${t('space.remove')} ${person.name || index + 1}`} onClick={() => setRemoving(person.handle)}><Trash2 aria-hidden /></Button>
                </TableCell>
              </TableRow>
              {removing === person.handle && <TableRow className="bg-muted hover:bg-muted">
                <TableCell colSpan={FIELDS.length + 3} className="whitespace-normal">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="flex-1 text-sm">{t('space.removeNote')}</p>
                    <Button type="button" variant="outline" className="h-9" onClick={() => removePerson(person.handle)}>{t('space.confirmRemove')}</Button>
                    <Button type="button" variant="ghost" className="h-9" onClick={() => setRemoving(null)}>{t('state.cancel')}</Button>
                  </div>
                </TableCell>
              </TableRow>}
            </Fragment>)}</TableBody>
          </Table>
        </div>}
        {input.people.length > 0 && <p className="text-sm">{readyPeople}/{input.people.length} · {t('space.ready')}. {t('space.limit')}</p>}
      </section>

      <section className="space-y-3 border-t pt-6" aria-labelledby={`${prefix}-contacts`}>
        <h3 id={`${prefix}-contacts`} className="font-semibold">{t('space.contacts')}</h3>
        <p className="max-w-prose text-sm">{t('space.contactsNote')}</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {LEVELS.map(level => <label key={level} htmlFor={`${prefix}-${level}`} className="space-y-1 text-sm font-medium">
            <span>{level}</span>
            <select id={`${prefix}-${level}`} className={selectClass} value={input.contacts[level] ?? ''} onChange={event => edit({ contacts: { ...input.contacts, [level]: event.target.value || null } })}>
              <option value="">{t('space.unassigned')}</option>
              {input.people.map((person, index) => <option key={person.handle} value={person.handle}>{person.name || `${t('space.unnamed')} ${index + 1}`}</option>)}
            </select>
          </label>)}
        </div>
        <label htmlFor={`${prefix}-on-call`} className="block max-w-md space-y-1 text-sm font-medium">
          <span>{t('space.onCall')}</span>
          <select id={`${prefix}-on-call`} className={selectClass} value={input.onCall ?? ''} onChange={event => edit({ onCall: event.target.value || null })}>
            <option value="">{t('space.unassigned')}</option>
            {input.people.map((person, index) => <option key={person.handle} value={person.handle}>{person.name || `${t('space.unnamed')} ${index + 1}`}</option>)}
          </select>
        </label>
      </section>
    </fieldset>
    <div className="mt-7 space-y-3 border-t pt-5">
      {error && <p role="alert" className="flex max-w-prose items-start gap-2 rounded-md bg-breached/10 p-3 text-sm font-medium text-breached"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{error}</p>}
      {saved && <p role="status" className="flex items-center gap-2 text-sm text-healthy"><Check className="size-4" aria-hidden />{t('space.saved')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={busy || (!dirty && baseline.revision > 0)}><Save aria-hidden />{busy ? t('space.saving') : t('space.save')}</Button>
        {dirty && <Button type="button" variant="ghost" className="h-auto min-h-11 max-w-full whitespace-normal py-2" disabled={busy} onClick={() => { setInput(toInput(baseline)); setError(null); setSaved(false); setReloadConfirm(false); setRemoving(null); }}>{t('space.discard')}</Button>}
        <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal py-2" disabled={busy} onClick={() => dirty ? setReloadConfirm(true) : reload()}>{t('space.reload')}</Button>
      </div>
      {reloadConfirm && <div className="space-y-2 rounded-md border bg-muted p-3">
        <p className="text-sm">{t('space.reloadWarning')}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal py-2" disabled={busy} onClick={reload}>{t('space.reloadConfirm')}</Button>
          <Button type="button" variant="ghost" className="min-h-11" disabled={busy} onClick={() => setReloadConfirm(false)}>{t('state.cancel')}</Button>
        </div>
      </div>}
    </div>
  </form>;
}
