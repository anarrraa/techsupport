import express from 'express';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { generatePDF, generateExcel } from '../monthly-report/export.ts';
import { db, deliveryHistory, docClients, monthSnapshots, searchDocChunks, staffMembers, reminderSpaces, supportFiles } from './db.ts';
import { MAX_HISTORY_READ, type DeliveryHistory } from '../reminder/message-history.ts';
import { parseSpaceInput, spaceId, SpaceConflictError, SpaceInputError, type SpaceStore } from '../spaces/spaces.ts';
import { answerQuestion, MAX_QUESTION_CHARS, type ChatDeps } from '../docs-chat/chat.ts';
import { answer, embed } from '../docs-chat/vertex.ts';
import { aggregateMonth, monthRange, MonthlyReportLimitError, type SnapshotRow } from '../monthly-report/monthly-report.ts';
import { assertSupportRows, buildSupportReport, suggestPeriod, SupportInputError, type ClientConfig, type Row } from '../support-report/support-report.ts';
import { readRows, writeRows } from '../support-report/input.ts';
import { fetchSupportRows } from '../support-report/jira-rows.ts';
import { fetchStatRows, type StatRow } from '../monthly-report/jira-stats.ts';
import { loadJiraConfig } from '../shared/config.ts';
import { ExternalRequestError } from '../shared/http.ts';
import { renderSupportReportPdf } from '../support-report/pdf.ts';
import { assertExposure, AuthError, authConfig, cookie, finishLogin, LOGIN_COOKIE, logoutUrl, normalizeEmail, readCookie, readSession, SESSION_COOKIE, startLogin, type AuthConfig, type LoginDeps } from './auth.ts';

interface ReportStore {
	check(): Promise<unknown>;
	read(start: Date, end: Date): Promise<SnapshotRow[]>;
}

interface MemberStore {
	has(email: string): Promise<boolean>;
	list(): Promise<string[]>;
	add(email: string): Promise<void>;
	remove(email: string): Promise<void>;
}

export type SupportFile = { id: number; config: string; client: string; group: string; from: string; to: string; filename: string; savedAt: string };
export interface SupportFileStore {
	/** Newest periods first, without the PDF bytes. */
	list(): Promise<SupportFile[]>;
	read(id: number): Promise<{ filename: string; pdf: Uint8Array } | null>;
	/** Replaces the file for the same config, group and period. */
	save(file: Omit<SupportFile, 'id' | 'savedAt'> & { pdf: Buffer }): Promise<number>;
	remove(id: number): Promise<void>;
}

export const MAX_SUPPORT_ROWS = 20_000;
const SUPPORT_CONFIG_DIR = 'config/support-report';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Client configs, read per request: `SUPPORT_REPORT_CONFIGS` (a JSON object of id → config; hosts with no
 * local files) or the local, gitignored `config/support-report/<id>.json`. A broken config fails visibly.
 */
async function readSupportConfigs(): Promise<Record<string, ClientConfig>> {
	const fromEnv = process.env.SUPPORT_REPORT_CONFIGS;
	const entries: Array<[string, ClientConfig]> = fromEnv ? Object.entries(JSON.parse(fromEnv)) : await readSupportConfigDir();
	for (const [id, config] of entries) {
		if (!/^[a-z0-9-]+$/.test(id) || typeof config.client !== 'string' || !Array.isArray(config.groups) || !config.groups.length || typeof config.sections !== 'object') {
			throw new Error(`Invalid support report config ${id}: needs client, groups and sections`);
		}
	}
	return Object.fromEntries(entries);
}

async function readSupportConfigDir() {
	const files = await readdir(SUPPORT_CONFIG_DIR).catch((error) => {
		if (error.code === 'ENOENT') return [];
		throw error;
	});
	return Promise.all(files.filter((f) => /^[a-z0-9-]+\.json$/.test(f)).map(async (f): Promise<[string, ClientConfig]> =>
		[f.slice(0, -5), JSON.parse(await readFile(join(SUPPORT_CONFIG_DIR, f), 'utf8'))]));
}

class HttpError extends Error {
	readonly status: number;
	constructor(status: number, message: string) { super(message); this.status = status; }
}

// RFC 5987 attr-char excludes ' ( ) * which encodeURIComponent leaves as-is.
const rfc5987 = (value: string) => encodeURIComponent(value).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const signInPage = (message: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign-in</title></head>
<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem"><p>${escapeHtml(message)}</p><p><a href="/api/auth/login">Sign in again · Дахин нэвтрэх</a></p></body></html>`;

// Parse the uploaded export in memory; nothing is stored. The file is the user's own, so read errors are shown.
async function uploadedRows(req: express.Request) {
	if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'Upload an .xlsx or .csv file');
	let rows;
	try {
		rows = await readRows(req.body, String(req.query.filename ?? ''));
	} catch (error) {
		throw new HttpError(400, error instanceof Error ? error.message : 'Could not read the file');
	}
	if (rows.length > MAX_SUPPORT_ROWS) throw new HttpError(413, `The file has more than ${MAX_SUPPORT_ROWS} rows`);
	assertSupportRows(rows);
	return rows;
}

// Both transports use the same monthly snapshot aggregation. No sample fallback.
export function createApp(store: ReportStore = {
	check: () => db().$queryRaw`SELECT 1`,
	read: monthSnapshots,
}, supportConfigs: () => Promise<Record<string, ClientConfig>> = readSupportConfigs, chat: ChatDeps & { clients(): Promise<string[]> } = {
	embedQuery: async (question) => (await embed([question], 'query'))[0],
	search: searchDocChunks,
	answer,
	clients: docClients,
}, auth: AuthConfig | null = null, loginDeps?: LoginDeps, frontendDir = 'frontend/dist', members: MemberStore = staffMembers, spaces: SpaceStore = reminderSpaces,
pullSupportRows: (config: ClientConfig, period: { from: string; to: string }) => Promise<Row[]> = (config, period) => fetchSupportRows(loadJiraConfig(), config, period),
files: SupportFileStore = supportFiles, deliveries: DeliveryHistory = deliveryHistory,
pullStats: () => Promise<StatRow[]> = () => fetchStatRows(loadJiraConfig())) {
	const app = express();
	// Under Vercel's 4.5 MB function body cap, so local and hosted refuse the same files.
	const upload = express.raw({ type: () => true, limit: '4mb' });
	// All staff/API responses (including auth failures) can contain private state.
	app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

	// Probes use /health (checks the database). /api/health is open to anyone, so it never touches the small DB pool.
	app.get('/health', async (_req, res) => {
		try {
			await store.check();
			res.json({ status: 'ok', database: 'connected' });
		} catch {
			res.status(503).json({ status: 'unavailable', database: 'unavailable' });
		}
	});
	app.get('/api/health', (_req, res) => { res.json({ status: 'ok' }); });
	// Draft queries, staff identities and client reports are private, including access/error responses.
	app.use(['/api/spaces', '/api/support-reports', '/api/reminder-deliveries'], (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

	// No auth config means loopback-only dev (assertExposure); with it, every other /api route needs a session
	// of a current team member. Checked per request, so removing someone takes effect at once.
	const isMember = async (email: string) => email === auth?.superadminEmail || await members.has(email);
	const isSuperadmin = (res: express.Response) => !auth || res.locals.user?.email === auth.superadminEmail;
	if (auth) {
		app.get('/api/auth/login', (_req, res) => {
			const login = startLogin(auth);
			res.setHeader('Set-Cookie', login.cookie);
			res.redirect(302, login.url);
		});
		// A top-level navigation from Entra: failures get a page with a way back, not bare JSON. The login cookie is spent either way.
		app.get('/api/auth/callback', async (req, res) => {
			try {
				const session = await finishLogin(auth, req.query, readCookie(req.headers.cookie, LOGIN_COOKIE), loginDeps);
				if (!await isMember(session.email)) throw new AuthError(403, 'Your account is not on the Tech Success team; ask the admin to add you');
				res.setHeader('Set-Cookie', [session.cookie, cookie(LOGIN_COOKIE, '', 0)]);
				res.redirect(302, '/');
			} catch (error) {
				const [status, message] = error instanceof AuthError ? [error.status, error.message] : [502, 'Sign-in failed; try again'];
				console.error(`sign-in failed: ${status}`);
				res.setHeader('Set-Cookie', cookie(LOGIN_COOKIE, '', 0));
				res.status(status).type('html').send(signInPage(message));
			}
		});
		// POST from our own page only: a cross-site form must not be able to sign staff out.
		app.post('/api/auth/logout', (req, res) => {
			if (req.headers.origin !== auth.publicUrl) {
				res.status(403).json({ error: 'Cross-origin sign-out refused' });
				return;
			}
			res.setHeader('Set-Cookie', cookie(SESSION_COOKIE, '', 0));
			res.redirect(303, logoutUrl(auth));
		});
		app.use('/api', async (req, res, next) => {
			const session = readSession(auth, req.headers.cookie);
			if (!session) {
				res.status(401).json({ error: 'Sign in required' });
				return;
			}
			try {
				if (!await isMember(session.email)) {
					res.setHeader('Set-Cookie', cookie(SESSION_COOKIE, '', 0));
					res.status(403).json({ error: 'Your account is no longer on the Tech Success team' });
					return;
				}
			} catch (error) {
				next(error);
				return;
			}
			// Writes only from our own page: SameSite=Lax still sends the cookie from a sibling subdomain, and a
			// text/plain upload needs no CORS preflight. Fetch always sends Origin on a POST/PUT/DELETE.
			if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== auth.publicUrl) {
				res.status(403).json({ error: 'Cross-origin change refused' });
				return;
			}
			res.locals.user = session;
			next();
		});
		app.get('/api/auth/me', (_req, res) => { res.json({ ...res.locals.user, superadmin: isSuperadmin(res) }); });
	}

	// Team list for every member; only the superadmin changes it. Without auth (loopback dev) the developer is the admin.
	app.get('/api/members', async (_req, res, next) => {
		try { res.json({ superadmin: auth?.superadminEmail ?? null, members: await members.list() }); } catch (error) { next(error); }
	});
	app.post('/api/members', express.json({ limit: '1kb' }), async (req, res, next) => {
		try {
			if (!isSuperadmin(res)) throw new HttpError(403, 'Only the admin can change the team');
			const email = normalizeEmail((req.body ?? {}).email);
			if (!email) throw new HttpError(400, 'email must be an email address');
			await members.add(email);
			res.status(201).json({ email });
		} catch (error) { next(error); }
	});
	app.delete('/api/members/:email', async (req, res, next) => {
		try {
			if (!isSuperadmin(res)) throw new HttpError(403, 'Only the admin can change the team');
			const email = normalizeEmail(req.params.email);
			if (!email) throw new HttpError(400, 'email must be an email address');
			if (email === auth?.superadminEmail) throw new HttpError(400, 'The admin cannot be removed');
			await members.remove(email);
			res.status(204).end();
		} catch (error) { next(error); }
	});

	// Space people configure future reminder routing; they do not grant application login.
	// Keep all draft reads restricted too, rather than expose the directory to every staff account.
	app.use('/api/spaces', (req, res, next) => {
		if (!isSuperadmin(res)) { next(new HttpError(403, 'Only the admin can manage reminder spaces')); return; }
		next();
	});
	app.get('/api/spaces', async (_req, res, next) => {
		try { res.json({ spaces: await spaces.list() }); }
		catch { next(new HttpError(503, 'Space database unavailable')); }
	});
	app.put('/api/spaces/:id', express.json({ limit: '128kb' }), async (req, res, next) => {
		try {
			const id = spaceId(req.params.id);
			if (!id) throw new HttpError(404, 'Unknown space');
			const input = parseSpaceInput(req.body);
			try { res.json(await spaces.save(id, input)); }
			catch (error) {
				if (error instanceof SpaceConflictError) throw new HttpError(409, error.message);
				if (error instanceof SpaceInputError) throw error;
				throw new HttpError(503, 'Space database unavailable');
			}
		} catch (error) { next(error); }
	});

	// Cache successful reads only. A refresh joins an existing pull instead of starting another fan-out.
	type Stats = { at: number; rows: StatRow[] };
	let stats: Stats | null = null;
	let pendingStats: Promise<Stats> | null = null;
	app.get('/api/jira-stats', async (req, res, next) => {
		try {
			if (req.query.fresh !== undefined && req.query.fresh !== '1') throw new HttpError(400, 'fresh must be 1 when supplied');
			if (!pendingStats && (!stats || req.query.fresh === '1' || Date.now() - stats.at >= 10 * 60_000)) {
				pendingStats = Promise.resolve().then(pullStats)
					.then(rows => (stats = { at: Date.now(), rows }))
					.catch(error => { stats = null; throw error; })
					.finally(() => { pendingStats = null; });
			}
			const result = pendingStats ? await pendingStats : stats!;
			res.setHeader('Cache-Control', 'private, no-store');
			res.json({ fetchedAt: new Date(result.at).toISOString(), rows: result.rows });
		} catch (error) { next(error instanceof HttpError ? error : new HttpError(502, 'Jira statistics unavailable')); }
	});

	// Sent Teams reminders (exact text and directory recipients): private like the space directory, admin only.
	app.get('/api/reminder-deliveries', async (req, res, next) => {
		try {
			if (!isSuperadmin(res)) throw new HttpError(403, 'Only the admin can read reminder history');
			const days = Number(req.query.days ?? 30);
			if (!Number.isInteger(days) || days < 1 || days > 90) throw new HttpError(400, 'days must be 1-90');
			let rows;
			try { rows = await deliveries.since(new Date(Date.now() - days * 86_400_000)); }
			catch { throw new HttpError(503, 'History database unavailable'); }
			res.json({ deliveries: rows.slice(0, MAX_HISTORY_READ), truncated: rows.length > MAX_HISTORY_READ });
		} catch (error) { next(error); }
	});

	app.get('/api/chat/clients', async (_req, res, next) => {
		try { res.json(await chat.clients()); } catch (error) { next(error); }
	});

	// Logs carry status, latency and counts only: never the question, the documents, or the answer (prd-docs-chat.md).
	app.post('/api/chat', express.json({ limit: '16kb' }), async (req, res, next) => {
		const started = Date.now();
		try {
			const { question, locale, client } = (req.body ?? {}) as Record<string, unknown>;
			const text = typeof question === 'string' ? question.trim() : '';
			if (!text || text.length > MAX_QUESTION_CHARS) throw new HttpError(400, `question must be 1-${MAX_QUESTION_CHARS} characters`);
			if (locale !== 'mn' && locale !== 'en') throw new HttpError(400, 'locale must be "mn" or "en"');
			if (client !== undefined && (typeof client !== 'string' || !client)) throw new HttpError(400, 'client must be a non-empty string');
			const result = await answerQuestion(text, locale, client, chat);
			console.log(`chat: 200 in ${Date.now() - started}ms, ${result.sources.length} sources`);
			res.json(result);
		} catch (error) {
			console.error(`chat: failed in ${Date.now() - started}ms`);
			next(error);
		}
	});

	app.get('/api/support-reports/configs', async (_req, res, next) => {
		try {
			res.json(Object.entries(await supportConfigs()).map(([id, c]) => ({ id, client: c.client, groups: c.groups.map((g) => g.name), jira: Boolean(c.jira) })));
		} catch (error) { next(error); }
	});

	app.post('/api/support-reports/period', upload, async (req, res, next) => {
		try { res.json(suggestPeriod(await uploadedRows(req))); } catch (error) { next(error); }
	});

	async function supportTarget(query: express.Request['query']) {
		const { config: id, from, to } = query;
		if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) throw new HttpError(400, 'config must match [a-z0-9-]+');
		if (typeof from !== 'string' || typeof to !== 'string' || !MONTH.test(from) || !MONTH.test(to) || from > to) {
			throw new HttpError(400, 'from and to must be YYYY-MM with from <= to');
		}
		const configs = await supportConfigs();
		const config = Object.hasOwn(configs, id) ? configs[id] : undefined;
		if (!config) throw new HttpError(404, `Unknown config: ${id}`);
		return { id, config, period: { from, to }, label: from === to ? from : `${from}_${to}` };
	}

	// The period's tickets from Jira as a workbook with empty manual columns; staff fill it and upload it back.
	app.get('/api/support-reports/jira', async (req, res, next) => {
		try {
			const { config, period, label } = await supportTarget(req.query);
			if (!config.jira) throw new HttpError(400, `${config.client} has no Jira query configured`);
			const rows = await pullSupportRows(config, period);
			if (!rows.length) throw new HttpError(400, 'Jira returned no tickets for the period');
			res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
			res.setHeader('Content-Disposition', `attachment; filename="jira-${label}.xlsx"; filename*=UTF-8''${rfc5987(`${config.client} ${label}.xlsx`)}`);
			res.send(await writeRows(rows));
		} catch (error) { next(error); }
	});

	app.post('/api/support-reports', upload, async (req, res, next) => {
		try {
			const { id, config, period, label } = await supportTarget(req.query);
			const { group } = req.query;
			const index = Number(group);
			if (typeof group !== 'string' || !/^\d+$/.test(group) || index >= config.groups.length) {
				throw new HttpError(400, `group must be an index from 0 to ${config.groups.length - 1}`);
			}
			const rows = await uploadedRows(req);
			const built = buildSupportReport(rows, config, period)[index];
			const pdf = await renderSupportReportPdf(built, config, period, new Date());
			const filename = `${built.group} ${label}.pdf`;
			const saved = await files.save({ config: id, client: config.client, group: built.group, ...period, filename, pdf });
			res.setHeader('X-Support-File', String(saved));
			sendPdf(res, `support-report-${label}.pdf`, filename, pdf);
		} catch (error) { next(error); }
	});

	function sendPdf(res: express.Response, ascii: string, filename: string, pdf: Uint8Array) {
		res.setHeader('Content-Type', 'application/pdf');
		res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${rfc5987(filename)}`);
		res.send(Buffer.from(pdf));
	}

	const fileId = (req: express.Request) => {
		const raw = String(req.params.id);
		if (!/^\d{1,9}$/.test(raw)) throw new HttpError(400, 'id must be a number');
		return Number(raw);
	};

	app.get('/api/support-reports/files', async (_req, res, next) => {
		try { res.json(await files.list()); } catch (error) { next(error); }
	});

	app.get('/api/support-reports/files/:id', async (req, res, next) => {
		try {
			const file = await files.read(fileId(req));
			if (!file) throw new HttpError(404, 'File not found');
			sendPdf(res, `support-report-${fileId(req)}.pdf`, file.filename, file.pdf);
		} catch (error) { next(error); }
	});

	app.delete('/api/support-reports/files/:id', async (req, res, next) => {
		try {
			await files.remove(fileId(req));
			res.status(204).end();
		} catch (error) { next(error); }
	});

	app.get(['/api/reports/:month', '/api/reports/:month/export'], async (req, res) => {
		const month = String(req.params.month);
		const range = monthRange(month);
		if (!range) {
			res.status(400).json({ error: 'month must be YYYY-MM' });
			return;
		}
		const exporting = req.path.endsWith('/export');
		const format = req.query.format;
		if (exporting && format !== 'pdf' && format !== 'excel') {
			res.status(400).json({ error: 'format must be "pdf" or "excel"' });
			return;
		}
		let report;
		try {
			report = aggregateMonth(month, await store.read(range.start, range.end));
		} catch (error) {
			if (error instanceof MonthlyReportLimitError) {
				res.status(413).json({ error: 'Monthly report exceeds snapshot limit' });
				return;
			}
			res.status(503).json({ error: 'Report database unavailable' });
			return;
		}
		if (exporting) {
			try {
				const pdf = format === 'pdf';
				const file = pdf ? await generatePDF(report) : await generateExcel(report);
				res.setHeader('Content-Type', pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
				res.setHeader('Content-Disposition', `attachment; filename="SLA-Report-${month}.${pdf ? 'pdf' : 'xlsx'}"`);
				res.send(file);
			} catch {
				res.status(500).json({ error: 'Failed to generate export' });
			}
			return;
		}
		const priorityMap: Record<string, string> = { Highest: 'critical', High: 'high', Medium: 'medium', Low: 'low', Lowest: 'low' };
		const order = ['critical', 'high', 'medium', 'low'];
		const buckets = new Map<string, { tickets: number; firstResponseBreached: number; resolutionBreached: number }>();
		for (const [name, counts] of Object.entries(report.byPriority)) {
			const priority = priorityMap[name];
			if (!priority) continue; // Unknown schemes still count in totals.
			const bucket = buckets.get(priority) ?? { tickets: 0, firstResponseBreached: 0, resolutionBreached: 0 };
			bucket.tickets += counts.tickets;
			bucket.firstResponseBreached += counts.firstResponseBreached;
			bucket.resolutionBreached += counts.resolutionBreached;
			buckets.set(priority, bucket);
		}

		res.json({
			...report,
			generatedAt: new Date().toISOString(),
			summary: {
				tickets: { value: report.tickets, previous: null },
				breaches: { value: report.firstResponseBreached, previous: null },
				resolutionBreaches: { value: report.resolutionBreached, previous: null },
				compliance: { value: report.firstResponseBreachRate === null ? null : 1 - report.firstResponseBreachRate, previous: null },
				avgFirstResponseMinutes: { value: null, previous: null },
			},
			priorityTotals: report.byPriority,
			byPriority: order.flatMap(priority => {
				const counts = buckets.get(priority);
				return counts ? [{ priority, ...counts, breaches: counts.firstResponseBreached,
					avgFirstResponseMinutes: null, goalMinutes: null }] : [];
			}),
			team: [], trend: [],
		});
	});
	// The built frontend (container image). Its files are public, as the repo is; only /api needs a session.
	if (existsSync(frontendDir)) {
		app.use(express.static(frontendDir));
		app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile('index.html', { root: frontendDir }));
	}
	// JSON errors, logging the status only. Known input problems and body-parser 4xx (size, encoding) are the client's;
	// anything else is a server fault whose details are never echoed.
	app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
		const parserStatus = Number((error as { status?: unknown } | null)?.status);
		const chatBody = req.path === '/api/chat';
		const spaceBody = req.path === '/api/spaces' || req.path.startsWith('/api/spaces/');
		const [status, message] = error instanceof HttpError ? [error.status, error.message]
			: error instanceof SpaceInputError ? [400, error.message]
			: error instanceof SupportInputError ? [400, error.message]
			// Jira's own 401/403 means our integration token, not the staff session; its body is never echoed.
			: error instanceof ExternalRequestError ? [502, 'Jira request failed']
			: parserStatus === 413 ? [413, chatBody || spaceBody ? 'Request body too large' : 'The file is larger than 4 MB']
			: parserStatus >= 400 && parserStatus < 500 ? [parserStatus, chatBody || spaceBody ? 'Invalid request body' : 'The upload could not be read']
			: [500, 'Internal error'];
		console.error(`request failed: ${status}`);
		res.status(status).json({ error: message });
	});
	return app;
}

/** The image sets only PORT (Cloud Run); BACKEND_PORT wins locally so a stray PORT can't move the Vite proxy target. */
export const listenPort = (env: Record<string, string | undefined> = process.env) => Number(env.BACKEND_PORT ?? env.PORT ?? 3001);

if (import.meta.main) {
	// Without auth env the server refuses any non-loopback host (prd-hosting-auth.md).
	const port = listenPort();
	const host = process.env.BACKEND_HOST ?? '127.0.0.1';
	const auth = authConfig();
	assertExposure(host, auth);
	createApp(undefined, undefined, undefined, auth).listen(port, host, () => console.log(`Backend listening on http://${host}:${port}${auth ? ' (Entra login)' : ''}`));
}
