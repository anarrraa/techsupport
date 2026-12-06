import * as v from 'valibot';

/**
 * Private reminder setup drafts. These values are not consulted by the scheduled
 * workflow until contracts, identities and delivery have been reviewed separately.
 */
export const SPACE_IDS = ['DC', 'SHT', 'APUT'] as const;
export type SpaceId = typeof SPACE_IDS[number];

export interface SpacePerson {
	handle: string;
	name: string;
	email: string | null;
	jiraAccountId: string | null;
	entraObjectId: string | null;
}

export interface SpaceContacts {
	L2: string | null;
	L3: string | null;
	L4: string | null;
	L5: string | null;
}

export interface SpaceInput {
	name: string;
	jql: string;
	people: SpacePerson[];
	contacts: SpaceContacts;
	onCall: string | null;
	/** Zero means that this space has never been saved. */
	revision: number;
}

export interface SpaceDraft extends SpaceInput {
	id: SpaceId;
	projectKey: SpaceId;
	updatedAt: string | null;
	status: 'draft';
	slaStatus: 'pending-review';
}

export class SpaceInputError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SpaceInputError';
	}
}

export class SpaceConflictError extends Error {
	constructor() {
		super('Space changed; reload it before saving again');
		this.name = 'SpaceConflictError';
	}
}

export interface SpaceStore {
	list(): Promise<SpaceDraft[]>;
	save(id: SpaceId, input: SpaceInput): Promise<SpaceDraft>;
}

export const MAX_SPACE_PEOPLE = 100;
export const MAX_SPACE_REVISION = 2_147_483_647; // PostgreSQL/Prisma Int, also checked before incrementing.
const CONTACT_LEVELS = ['L2', 'L3', 'L4', 'L5'] as const;
const NAMES: Record<SpaceId, string> = { DC: 'DC', SHT: 'Shunkhlai', APUT: 'APU' };
const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
const EMAIL = v.pipe(v.string(), v.email());

export function spaceId(value: unknown): SpaceId | null {
	return typeof value === 'string' && SPACE_IDS.some(id => id === value) ? value as SpaceId : null;
}

/** Suggested project scopes, never a claim that the query has run successfully. */
export function defaultSpace(id: SpaceId): SpaceDraft {
	return {
		id, projectKey: id, name: NAMES[id],
		jql: `project = ${id} AND statusCategory != Done AND assignee is not EMPTY ORDER BY priority DESC, updated ASC`,
		people: [], contacts: { L2: null, L3: null, L4: null, L5: null }, onCall: null,
		revision: 0, updatedAt: null, status: 'draft', slaStatus: 'pending-review',
	};
}

/** All errors are fixed copy: private identities and query text never enter them. */
export function parseSpaceInput(value: unknown): SpaceInput {
	const input = object(value, ['name', 'jql', 'people', 'contacts', 'onCall', 'revision']);
	const name = text(input.name, 'Space name', 80);
	const jql = text(input.jql, 'JQL', 4_000, true);
	if (!Number.isInteger(input.revision) || (input.revision as number) < 0 || (input.revision as number) > MAX_SPACE_REVISION) {
		throw new SpaceInputError('Revision must be an integer from 0 to 2147483647');
	}
	if (!Array.isArray(input.people) || input.people.length > MAX_SPACE_PEOPLE) {
		throw new SpaceInputError(`People must be an array of at most ${MAX_SPACE_PEOPLE} entries`);
	}
	const people = input.people.map(parsePerson);
	unique(people.map(person => person.handle), 'Person handles');
	unique(people.map(person => person.jiraAccountId), 'Jira account ids');
	unique(people.map(person => person.entraObjectId), 'Entra object ids');

	const rawContacts = object(input.contacts, CONTACT_LEVELS);
	const handles = new Set(people.map(person => person.handle));
	const contacts: SpaceContacts = {
		L2: contact(rawContacts.L2, handles), L3: contact(rawContacts.L3, handles),
		L4: contact(rawContacts.L4, handles), L5: contact(rawContacts.L5, handles),
	};
	const onCall = contact(input.onCall, handles);
	return { name, jql, people, contacts, onCall, revision: input.revision as number };
}

/** Identity completeness only; this does not verify Jira, Entra or SLA readiness. */
export function spaceReadiness(space: Pick<SpaceInput, 'people' | 'contacts'>): {
	people: number; readyPeople: number; missingContacts: string[];
} {
	return {
		people: space.people.length,
		readyPeople: space.people.filter(person => person.jiraAccountId && person.entraObjectId).length,
		missingContacts: CONTACT_LEVELS.filter(level => space.contacts[level] === null),
	};
}

function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new SpaceInputError('Space configuration must contain the required fields');
	}
	const input = value as Record<string, unknown>;
	if (Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
		throw new SpaceInputError('Unexpected or missing fields in space configuration');
	}
	return input;
}

function text(value: unknown, label: string, max: number, multiline = false): string {
	if (typeof value !== 'string' || value.length > max || !value.trim()) {
		throw new SpaceInputError(`${label} must contain 1-${max} characters`);
	}
	// CR/LF and tabs make long draft queries readable; identities remain single-line.
	const checked = multiline ? value.replace(/[\r\n\t]/g, '') : value;
	if (/\p{Cc}/u.test(checked)) throw new SpaceInputError(`${label} must not contain control characters`);
	return value.trim();
}

function nullableText(value: unknown, label: string, max: number): string | null {
	if (value === null || value === '') return null;
	if (typeof value === 'string' && value.length > max) {
		throw new SpaceInputError(`${label} must contain at most ${max} characters`);
	}
	if (typeof value === 'string' && !value.trim()) {
		if (/\p{Cc}/u.test(value)) throw new SpaceInputError(`${label} must not contain control characters`);
		return null;
	}
	return text(value, label, max);
}

function parsePerson(value: unknown): SpacePerson {
	const input = object(value, ['handle', 'name', 'email', 'jiraAccountId', 'entraObjectId']);
	const handle = text(input.handle, 'Person handle', 64);
	if (!HANDLE.test(handle)) throw new SpaceInputError('Person handles must use lowercase letters, numbers and single hyphens');
	const name = text(input.name, 'Person name', 80);
	const email = nullableText(input.email, 'Email', 254)?.toLowerCase() ?? null;
	if (email && !v.safeParse(EMAIL, email).success) {
		throw new SpaceInputError('Email must be a valid email address');
	}
	const jiraAccountId = nullableText(input.jiraAccountId, 'Jira account id', 128);
	const entraObjectId = nullableText(input.entraObjectId, 'Entra object id', 36)?.toLowerCase() ?? null;
	if (entraObjectId && (!UUID.test(entraObjectId) || entraObjectId === NIL_UUID)) {
		throw new SpaceInputError('Entra object id must be a non-placeholder UUID');
	}
	return { handle, name, email, jiraAccountId, entraObjectId };
}

function unique(values: Array<string | null>, label: string): void {
	const known = new Set<string>();
	for (const value of values) {
		if (value === null) continue;
		if (known.has(value)) throw new SpaceInputError(`${label} must be unique within the space`);
		known.add(value);
	}
}

function contact(value: unknown, handles: Set<string>): string | null {
	const handle = nullableText(value, 'Contact reference', 64);
	if (handle !== null && !handles.has(handle)) {
		throw new SpaceInputError('Every contact must reference a person in this space');
	}
	return handle;
}
