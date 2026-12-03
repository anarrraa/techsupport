import type { MonthlyReport } from '../../types/report.ts';
import type { Period } from '@backend/support-report/support-report.ts';
import type { ChatAnswer, Locale } from '@backend/docs-chat/chat.ts';

export class ReportRequestError extends Error {
  readonly status: number;
  constructor(status: number, message = `Report request failed (${status})`) { super(message); this.status = status; }
}

export const SIGN_IN_URL = '/api/auth/login';
const LOGIN_AT = 'loginAt';
const LOOP_MS = 60_000;

/** `expired`: a POST hit 401 (redirecting would lose the question or file). `failed`: login just ran and still no session. */
export const authProblems = new EventTarget();
export type AuthProblem = 'expired' | 'failed';

type LoginStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
// Private mode or no window (tests): null, and then we never auto-redirect, since nothing could stop a loop.
function sessionStore(): LoginStore | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * A 401 on a GET sends the browser to Entra login, at most once a minute: if the cookie is dropped (blocked cookies,
 * host mismatch), silent SSO would otherwise loop against Entra forever. Every other 401 is reported, not redirected.
 */
export function withLogin(fetcher: typeof fetch, {
  login = () => window.location.assign(SIGN_IN_URL), storage = sessionStore, now = Date.now,
}: { login?: () => void; storage?: () => LoginStore | null; now?: () => number } = {}): typeof fetch {
  return async (input, init) => {
    const response = await fetcher(input, init);
    if (response.status !== 401) return response;
    const store = storage();
    const report = (problem: AuthProblem) => authProblems.dispatchEvent(new Event(problem));
    try {
      if ((init?.method ?? 'GET').toUpperCase() !== 'GET') report('expired');
      else if (!store || now() - Number(store.getItem(LOGIN_AT) ?? 0) < LOOP_MS) report('failed');
      else {
        store.setItem(LOGIN_AT, String(now()));
        login();
      }
    } catch {
      report('failed');
    }
    return response;
  };
}

const apiFetch: typeof fetch = (input, init) => withLogin(fetch)(input, init);

/** The signed-in staff member; null when the server runs without login (localhost dev has no auth routes). */
export type Me = { name: string; email: string; superadmin: boolean };

export async function fetchMe(fetcher: typeof fetch = apiFetch, storage = sessionStore): Promise<Me | null> {
  const response = await fetcher('/api/auth/me', { signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new ReportRequestError(response.status);
  try {
    storage()?.removeItem(LOGIN_AT); // signed in: the next 401 may redirect again
  } catch {
    // Storage unavailable: nothing to clear.
  }
  return response.json();
}

/** Only the current and previous 11 UTC months, independent of local timezone. */
export function archiveMonths(now = new Date()): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const date = new Date(0);
    date.setUTCFullYear(now.getUTCFullYear(), now.getUTCMonth() - i, 1);
    return date.toISOString().slice(0, 7);
  });
}

export async function fetchReport(month: string, fetcher: typeof fetch = apiFetch): Promise<MonthlyReport> {
  const response = await fetcher(`/api/reports/${encodeURIComponent(month)}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new ReportRequestError(response.status);
  return response.json() as Promise<MonthlyReport>;
}

export async function fetchExport(month: string, format: 'pdf' | 'excel', fetcher: typeof fetch = apiFetch): Promise<Blob> {
  const response = await fetcher(`/api/reports/${encodeURIComponent(month)}/export?format=${format}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new ReportRequestError(response.status);
  return response.blob();
}

export async function loadArchive(read = fetchReport, now = new Date(), active = () => true): Promise<MonthlyReport[]> {
  const reports: MonthlyReport[] = [];
  for (const month of archiveMonths(now)) {
    if (!active()) return reports;
    const report = await read(month);
    if (report.snapshots > 0) reports.push(report);
  }
  return reports;
}

/** Localized lead for a rejected upload; the server's 400 reason (column names, ticket keys) follows as-is. */
export function supportErrorText(e: unknown, text: { invalid: string; tooLarge: string; expired: string; generic: string }): string {
  if (!(e instanceof ReportRequestError)) return text.generic;
  if (e.status === 413) return text.tooLarge;
  if (e.status === 401) return text.expired;
  // Other 4xx (stale config 404, ...) and a 400 without a server reason are not the file's fault.
  const hasReason = e.message !== new ReportRequestError(e.status).message;
  return e.status === 400 && hasReason ? `${text.invalid} ${e.message}` : text.generic;
}

export type SupportConfig = { id: string; client: string; groups: string[]; jira: boolean };

// 4xx bodies are our own validation messages (shown to the uploader); 5xx bodies are never echoed.
async function supportResponse(response: Response): Promise<Response> {
  if (response.ok) return response;
  const reason = response.status < 500 ? await response.json().then((b: { error?: unknown }) => b.error, () => undefined) : undefined;
  throw new ReportRequestError(response.status, typeof reason === 'string' ? reason : undefined);
}

export async function fetchSupportConfigs(fetcher: typeof fetch = apiFetch): Promise<SupportConfig[]> {
  return (await supportResponse(await fetcher('/api/support-reports/configs', { signal: AbortSignal.timeout(15_000) }))).json();
}

export async function fetchSupportPeriod(file: File, fetcher: typeof fetch = apiFetch): Promise<Period> {
  const query = new URLSearchParams({ filename: file.name });
  const response = await fetcher(`/api/support-reports/period?${query}`, { method: 'POST', body: file, signal: AbortSignal.timeout(60_000) });
  return (await supportResponse(response)).json();
}

/** Renders one group's PDF; the server files it (replacing the same group and period) and returns its id. */
export async function createSupportReport(file: File, params: Period & { config: string; group: number }, fetcher: typeof fetch = apiFetch): Promise<number> {
  const query = new URLSearchParams({ config: params.config, from: params.from, to: params.to, group: String(params.group), filename: file.name });
  const response = await supportResponse(await fetcher(`/api/support-reports?${query}`, { method: 'POST', body: file, signal: AbortSignal.timeout(60_000) }));
  return Number(response.headers.get('X-Support-File'));
}

export type SupportFile = { id: number; config: string; client: string; group: string; from: string; to: string; filename: string; savedAt: string };

/**
 * Same-origin, so an iframe or a download link can use it directly with the session cookie. Regenerating keeps the
 * id, so `savedAt` versions the URL: the iframe navigates to the new PDF instead of keeping the old one.
 */
export const supportFileUrl = ({ id, savedAt }: Pick<SupportFile, 'id' | 'savedAt'>) =>
  `/api/support-reports/files/${id}?v=${encodeURIComponent(savedAt)}`;

/** A file's months fill the period only when staff haven't picked one: the Jira pull for a quarter must stay a quarter. */
export const periodAfterUpload = (chosen: Period, fromFile: Period): Period => (chosen.from && chosen.to ? chosen : fromFile);

export async function fetchSupportFiles(fetcher: typeof fetch = apiFetch): Promise<SupportFile[]> {
  return (await supportResponse(await fetcher('/api/support-reports/files', { signal: AbortSignal.timeout(15_000) }))).json();
}

export async function deleteSupportFile(id: number, fetcher: typeof fetch = apiFetch): Promise<void> {
  await supportResponse(await fetcher(`/api/support-reports/files/${id}`, { method: 'DELETE', signal: AbortSignal.timeout(15_000) }));
}

/** The period's Jira tickets as an .xlsx with empty manual columns, to fill and upload back. */
export async function fetchSupportJira(params: Period & { config: string }, fetcher: typeof fetch = apiFetch): Promise<{ blob: Blob; filename: string }> {
  const query = new URLSearchParams({ config: params.config, from: params.from, to: params.to });
  const response = await supportResponse(await fetcher(`/api/support-reports/jira?${query}`, { signal: AbortSignal.timeout(60_000) }));
  return attachment(response, `jira-${params.from}.xlsx`);
}

async function attachment(response: Response, fallback: string) {
  const encoded = /filename\*=UTF-8''([^;]+)/.exec(response.headers.get('Content-Disposition') ?? '')?.[1];
  return { blob: await response.blob(), filename: encoded ? decodeURIComponent(encoded) : fallback };
}

export async function fetchChatClients(fetcher: typeof fetch = apiFetch): Promise<string[]> {
  return (await supportResponse(await fetcher('/api/chat/clients', { signal: AbortSignal.timeout(15_000) }))).json();
}

/** No `client` means all clients. */
export async function askChat(question: string, locale: Locale, client?: string, fetcher: typeof fetch = apiFetch): Promise<ChatAnswer> {
  const response = await fetcher('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, locale, client }),
    signal: AbortSignal.timeout(60_000),
  });
  return (await supportResponse(response)).json();
}

export type Team = { superadmin: string | null; members: string[] };

export async function fetchTeam(fetcher: typeof fetch = apiFetch): Promise<Team> {
  return (await supportResponse(await fetcher('/api/members', { signal: AbortSignal.timeout(15_000) }))).json();
}

export async function addMember(email: string, fetcher: typeof fetch = apiFetch): Promise<void> {
  await supportResponse(await fetcher('/api/members', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }), signal: AbortSignal.timeout(15_000),
  }));
}

export async function removeMember(email: string, fetcher: typeof fetch = apiFetch): Promise<void> {
  await supportResponse(await fetcher(`/api/members/${encodeURIComponent(email)}`, { method: 'DELETE', signal: AbortSignal.timeout(15_000) }));
}
