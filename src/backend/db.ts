import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.ts';
import type { JiraTicket } from '../shared/jira.ts';
import type { DocChunk } from '../docs-chat/chunk.ts';
import type { SupportFileStore } from './server.ts';
import type { RetrievedChunk } from '../docs-chat/chat.ts';
import { toSnapshotRows, MAX_MONTHLY_SNAPSHOTS, MonthlyReportLimitError, type SnapshotRow } from '../monthly-report/monthly-report.ts';
import { MAX_HISTORY_READ, MAX_MESSAGE_HISTORY_RECORDS, MESSAGE_HISTORY_BATCH_SIZE, type DeliveryHistory, type MessageDeliveryRecord } from '../reminder/message-history.ts';
import { defaultSpace, MAX_SPACE_REVISION, parseSpaceInput, spaceId, SPACE_IDS, SpaceConflictError, SpaceInputError, type SpaceDraft, type SpaceId, type SpaceInput, type SpaceStore } from '../spaces/spaces.ts';

let client: PrismaClient | undefined;

export function db() {
	if (!client) {
		const connectionString = process.env.DATABASE_URL;
		if (!connectionString) throw new Error('DATABASE_URL is required');
		client = new PrismaClient({ adapter: new PrismaPg({
			connectionString,
			connectionTimeoutMillis: 5000,
			query_timeout: 10000,
			statement_timeout: 10000,
			max: 4,
		}) });
	}
	return client;
}

/** One row per scanned ticket. Re-running the same instant is a no-op. */
export async function captureSnapshot(tickets: JiraTicket[], capturedAt: Date): Promise<number> {
	const { count } = await db().sLASnapshot.createMany({
		data: toSnapshotRows(tickets, capturedAt),
		skipDuplicates: true,
	});
	return count;
}

/** Best-effort caller handles failures without logging any private row contents. */
export async function captureMessageDeliveries(records: MessageDeliveryRecord[]): Promise<number> {
	if (records.length > MAX_MESSAGE_HISTORY_RECORDS) throw new Error('Message history exceeds per-run record limit');
	let count = 0;
	for (let start = 0; start < records.length; start += MESSAGE_HISTORY_BATCH_SIZE) {
		const result = await db().reminderDelivery.createMany({
			data: records.slice(start, start + MESSAGE_HISTORY_BATCH_SIZE),
		});
		count += result.count;
	}
	return count;
}

export const deliveryHistory: DeliveryHistory = {
	since: async (start) => (await db().reminderDelivery.findMany({
		where: { attemptedAt: { gte: start } }, orderBy: [{ attemptedAt: 'desc' }, { chunkIndex: 'asc' }], take: MAX_HISTORY_READ + 1,
	})).map((row) => ({ ...row, attemptedAt: row.attemptedAt.toISOString() })),
};

export async function monthSnapshots(start: Date, end: Date): Promise<SnapshotRow[]> {
	const rows = await db().sLASnapshot.findMany({
		where: { capturedAt: { gte: start, lt: end } },
		omit: { id: true },
		take: MAX_MONTHLY_SNAPSHOTS + 1,
	});
	if (rows.length > MAX_MONTHLY_SNAPSHOTS) throw new MonthlyReportLimitError();
	return rows;
}

export async function docChunkHashes(): Promise<string[]> {
	return (await db().docChunk.findMany({ select: { contentHash: true } })).map((row) => row.contentHash);
}

/** `embedding` is Unsupported in Prisma, so the row goes in as raw SQL. */
export async function insertDocChunk(chunk: DocChunk, embedding: number[]): Promise<void> {
	const { client: owner, system, path, heading, content, contentHash } = chunk;
	await db().$executeRaw`INSERT INTO "DocChunk" (client, system, path, heading, content, "contentHash", embedding, "updatedAt")
		VALUES (${owner}, ${system}, ${path}, ${heading}, ${content}, ${contentHash}, ${JSON.stringify(embedding)}::vector, now())
		ON CONFLICT ("contentHash") DO NOTHING`;
}

/**
 * Removes chunks whose file or text no longer exists, only for clients present on disk, so indexing
 * with one client's folder does not wipe the others. Returns the deleted count.
 */
export async function deleteDocChunksExcept(clients: string[], hashes: string[]): Promise<number> {
	return db().$executeRaw`DELETE FROM "DocChunk" WHERE client = ANY(${clients}::text[]) AND NOT ("contentHash" = ANY(${hashes}::text[]))`;
}

/** Nearest chunks by cosine distance. ponytail: sequential scan, add an HNSW index if latency matters. */
export async function searchDocChunks(vector: number[], client: string | undefined, limit: number): Promise<RetrievedChunk[]> {
	const v = JSON.stringify(vector);
	return client === undefined
		? db().$queryRaw`SELECT path, heading, content FROM "DocChunk" WHERE embedding IS NOT NULL ORDER BY embedding <=> ${v}::vector LIMIT ${limit}`
		: db().$queryRaw`SELECT path, heading, content FROM "DocChunk" WHERE embedding IS NOT NULL AND client = ${client} ORDER BY embedding <=> ${v}::vector LIMIT ${limit}`;
}

export async function docClients(): Promise<string[]> {
	const rows = await db().docChunk.findMany({ distinct: ['client'], select: { client: true }, orderBy: { client: 'asc' } });
	return rows.map((row) => row.client);
}

export const staffMembers = {
	has: async (email: string) => (await db().staffMember.count({ where: { email } })) > 0,
	list: async () => (await db().staffMember.findMany({ orderBy: { email: 'asc' }, select: { email: true } })).map((row) => row.email),
	add: async (email: string) => { await db().staffMember.upsert({ where: { email }, create: { email }, update: {} }); },
	remove: async (email: string) => { await db().staffMember.deleteMany({ where: { email } }); },
};

type StoredSpace = {
	id: string;
	name: string;
	jql: string;
	people: unknown;
	contacts: unknown;
	onCall: string | null;
	revision: number;
	updatedAt: Date;
};

function readSpace(row: StoredSpace): SpaceDraft {
	const id = spaceId(row.id);
	if (!id || row.revision < 1) throw new Error('Invalid stored space');
	// Validate JSON on reads as well: damaged persisted settings must not look healthy.
	const { revision, ...settings } = parseSpaceInput({
		name: row.name, jql: row.jql, people: row.people, contacts: row.contacts,
		onCall: row.onCall, revision: row.revision,
	});
	return { ...defaultSpace(id), ...settings, revision, updatedAt: row.updatedAt.toISOString() };
}

async function saveSpace(id: SpaceId, input: SpaceInput): Promise<SpaceDraft> {
	if (!spaceId(id)) throw new SpaceInputError('Unknown space');
	const { revision, ...settings } = parseSpaceInput(input);
	if (revision === MAX_SPACE_REVISION) throw new SpaceInputError('Space revision limit reached');
	const data = { ...settings, people: settings.people.map(person => ({ ...person })), contacts: { ...settings.contacts } };
	if (revision === 0) {
		try {
			return readSpace(await db().reminderSpace.create({ data: { id, ...data } }));
		} catch (error) {
			// Two administrators can both see the initial draft. Only one may create it.
			if ((error as { code?: string })?.code === 'P2002') throw new SpaceConflictError();
			throw error;
		}
	}
	// Compare and replace in one statement; a read followed by upsert loses concurrent edits.
	const rows = await db().reminderSpace.updateManyAndReturn({
		where: { id, revision }, data: { ...data, revision: { increment: 1 } },
	});
	if (rows.length !== 1) throw new SpaceConflictError();
	return readSpace(rows[0]);
}

/** Three private drafts only. GET has no seeding side effect; nothing here activates delivery. */
export const reminderSpaces: SpaceStore = {
	list: async () => {
		const rows = await db().reminderSpace.findMany({ where: { id: { in: [...SPACE_IDS] } }, take: SPACE_IDS.length });
		const saved = new Map(rows.map(row => [row.id, readSpace(row)]));
		return SPACE_IDS.map(id => saved.get(id) ?? defaultSpace(id));
	},
	save: saveSpace,
};

// ponytail: newest 500 only; page the list if one team ever keeps more.
const MAX_SUPPORT_FILES = 500;
const FILE_META = { id: true, config: true, client: true, group: true, from: true, to: true, filename: true, savedAt: true } as const;

export const supportFiles: SupportFileStore = {
	list: async () => (await db().supportReportFile.findMany({
		select: FILE_META, orderBy: [{ to: 'desc' }, { from: 'desc' }, { group: 'asc' }], take: MAX_SUPPORT_FILES,
	})).map((f) => ({ ...f, savedAt: f.savedAt.toISOString() })),
	read: (id) => db().supportReportFile.findUnique({ where: { id }, select: { filename: true, pdf: true } }),
	save: async ({ pdf, ...meta }) => {
		const data = { ...meta, pdf: new Uint8Array(pdf) };
		const { config, group, from, to } = meta;
		return (await db().supportReportFile.upsert({ where: { config_group_from_to: { config, group, from, to } }, create: data, update: data, select: { id: true } })).id;
	},
	remove: async (id) => { await db().supportReportFile.deleteMany({ where: { id } }); },
};

export async function disconnect(): Promise<void> {
	await client?.$disconnect();
	client = undefined;
}
