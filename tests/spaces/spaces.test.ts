import assert from 'node:assert/strict';
import test from 'node:test';
import {
	defaultSpace, MAX_SPACE_PEOPLE, MAX_SPACE_REVISION, parseSpaceInput, SPACE_IDS, spaceId,
	SpaceInputError, spaceReadiness, type SpaceInput, type SpacePerson,
} from '../../src/spaces/spaces.ts';

const OBJECT_ID = 'a1234567-b123-c123-d123-e123456789ab';

function person(overrides: Partial<SpacePerson> = {}): SpacePerson {
	return { handle: 'engineer', name: 'Example Engineer', email: null, jiraAccountId: null, entraObjectId: null, ...overrides };
}

function input(overrides: Partial<SpaceInput> = {}): SpaceInput {
	return {
		name: 'Example space', jql: 'project = DC AND statusCategory != Done',
		people: [], contacts: { L2: null, L3: null, L4: null, L5: null }, onCall: null, revision: 0,
		...overrides,
	};
}

test('only the three supported spaces have independent unsaved project-scoped defaults', () => {
	assert.deepEqual(SPACE_IDS, ['DC', 'SHT', 'APUT']);
	for (const id of SPACE_IDS) {
		assert.equal(spaceId(id), id);
		const draft = defaultSpace(id);
		assert.equal(draft.id, id);
		assert.equal(draft.projectKey, id);
		assert.match(draft.jql, new RegExp(`^project = ${id} AND `));
		assert.equal(draft.status, 'draft');
		assert.equal(draft.slaStatus, 'pending-review');
		assert.equal(draft.revision, 0);
		assert.equal(draft.updatedAt, null);
	}
	for (const invalid of ['OTHER', 'dc', '', null, 3, ['DC']]) assert.equal(spaceId(invalid), null);
	const first = defaultSpace('DC');
	first.people.push(person());
	first.contacts.L2 = 'engineer';
	assert.deepEqual(defaultSpace('DC').people, []);
	assert.equal(defaultSpace('DC').contacts.L2, null);
	assert.equal(defaultSpace('SHT').name, 'Shunkhlai');
	assert.equal(defaultSpace('APUT').name, 'APU');
});

test('a draft permits incomplete identities and normalizes values without changing Jira identity case', () => {
	const parsed = parseSpaceInput(input({
		name: ' Draft ', jql: '\tproject = DC\nAND statusCategory != Done\r\n',
		people: [person({ email: ' Person@Example.Invalid ', jiraAccountId: ' Jira-CASE ', entraObjectId: OBJECT_ID.toUpperCase() }),
			person({ handle: 'second', name: 'Хариуцагч', email: '', jiraAccountId: ' ', entraObjectId: '' })],
	}));
	assert.equal(parsed.name, 'Draft');
	assert.equal(parsed.jql, 'project = DC\nAND statusCategory != Done');
	assert.equal(parsed.people[0].email, 'person@example.invalid');
	assert.equal(parsed.people[0].jiraAccountId, 'Jira-CASE');
	assert.equal(parsed.people[0].entraObjectId, OBJECT_ID);
	assert.deepEqual(parsed.people[1], person({ handle: 'second', name: 'Хариуцагч' }));
});

test('draft readiness reports identity completeness and missing required contacts without implying verification', () => {
	const draft = input({
		people: [person({ jiraAccountId: 'jira-demo', entraObjectId: OBJECT_ID }), person({ handle: 'second', entraObjectId: OBJECT_ID })],
		contacts: { L2: 'engineer', L3: null, L4: 'engineer', L5: null },
	});
	assert.deepEqual(spaceReadiness(draft), { people: 2, readyPeople: 1, missingContacts: ['L3', 'L5'] });
});

test('unknown and missing fields cannot alter fixed status, project or activation through a draft save', () => {
	for (const key of ['id', 'projectKey', 'status', 'slaStatus', 'enabled', 'unexpected-private-input']) {
		assert.throws(() => parseSpaceInput({ ...input(), [key]: 'PRIVATE' }), SpaceInputError);
	}
	const incomplete = { ...input() } as Partial<SpaceInput>;
	delete incomplete.revision;
	assert.throws(() => parseSpaceInput(incomplete), SpaceInputError);
	assert.throws(() => parseSpaceInput(input({ people: [{ ...person(), extra: true } as SpacePerson] })), SpaceInputError);
	assert.throws(() => parseSpaceInput(input({ contacts: { L2: null } as SpaceInput['contacts'] })), SpaceInputError);
	for (const invalid of [null, [], false, 'draft', 1]) assert.throws(() => parseSpaceInput(invalid), SpaceInputError);
});

test('draft names, queries, people and revision have explicit bounds', () => {
	const valid = input({ name: 'x'.repeat(80), jql: 'x'.repeat(4_000), revision: MAX_SPACE_REVISION });
	assert.equal(parseSpaceInput(valid).name.length, 80);
	for (const override of [
		{ name: '' }, { name: 'x'.repeat(81) }, { jql: ' ' }, { jql: 'x'.repeat(4_001) },
		{ revision: -1 }, { revision: 1.5 }, { revision: MAX_SPACE_REVISION + 1 }, { revision: Number.MAX_SAFE_INTEGER }, { revision: NaN },
		{ people: Array.from({ length: MAX_SPACE_PEOPLE + 1 }, (_, index) => person({ handle: `person-${index}` })) },
	]) assert.throws(() => parseSpaceInput(input(override)), SpaceInputError);
	const many = Array.from({ length: MAX_SPACE_PEOPLE }, (_, index) => person({ handle: `person-${index}` }));
	assert.equal(parseSpaceInput(input({ people: many })).people.length, MAX_SPACE_PEOPLE);
	assert.throws(() => parseSpaceInput({ ...input(), revision: '0' }), SpaceInputError);
});

test('malformed and placeholder identities reject while null identities remain a valid draft', () => {
	for (const override of [
		{ handle: 'Upper' }, { handle: '-start' }, { handle: 'double--hyphen' }, { handle: 'x'.repeat(65) },
		{ name: '' }, { name: 'x'.repeat(81) },
		{ email: 'not-an-email' }, { email: 'a@example.invalid@else.invalid' }, { email: 'a'.repeat(255) },
		{ email: ' '.repeat(255) }, { jiraAccountId: ' '.repeat(129) },
		{ jiraAccountId: 'x'.repeat(129) }, { entraObjectId: 'person@example.invalid' },
		{ entraObjectId: '00000000-0000-0000-0000-000000000000' },
	]) assert.throws(() => parseSpaceInput(input({ people: [person(override)] })), SpaceInputError);
	assert.equal(parseSpaceInput(input({ people: [person()] })).people[0].entraObjectId, null);
});

test('control characters are rejected in identities, names and queries without rejecting multiline JQL', () => {
	for (const field of ['handle', 'name', 'email', 'jiraAccountId', 'entraObjectId'] as const) {
		assert.throws(() => parseSpaceInput(input({ people: [person({ [field]: '\n' })] })), SpaceInputError);
	}
	for (const control of ['\0', '\u0008', '\u007f', '\u0085']) {
		assert.throws(() => parseSpaceInput(input({ name: `Draft${control}` })), SpaceInputError);
		assert.throws(() => parseSpaceInput(input({ jql: `project = DC${control}` })), SpaceInputError);
	}
	assert.equal(parseSpaceInput(input({ jql: 'project = DC\n\tAND statusCategory != Done' })).jql.includes('\n'), true);
});

test('duplicate non-null handles and identities are rejected after normalization', () => {
	assert.throws(() => parseSpaceInput(input({ people: [person(), person()] })), /handles must be unique/);
	assert.throws(() => parseSpaceInput(input({ people: [person({ jiraAccountId: 'jira-demo' }), person({ handle: 'second', jiraAccountId: ' jira-demo ' })] })), /Jira account ids must be unique/);
	assert.throws(() => parseSpaceInput(input({ people: [person({ entraObjectId: OBJECT_ID }), person({ handle: 'second', entraObjectId: OBJECT_ID.toUpperCase() })] })), /Entra object ids must be unique/);
	assert.equal(parseSpaceInput(input({ people: [person(), person({ handle: 'second' })] })).people.length, 2);
});

test('contact references can share a person but cannot dangle after that person is removed', () => {
	const valid = input({
		people: [person()], contacts: { L2: 'engineer', L3: 'engineer', L4: null, L5: null }, onCall: 'engineer',
	});
	assert.equal(parseSpaceInput(valid).onCall, 'engineer');
	assert.throws(() => parseSpaceInput({ ...valid, people: [] }), /Every contact must reference/);
	assert.throws(() => parseSpaceInput(input({ onCall: 'absent' })), /Every contact must reference/);
	assert.throws(() => parseSpaceInput(input({ contacts: { L2: null, L3: null, L4: null, L5: 'absent' } })), /Every contact must reference/);
	assert.equal(parseSpaceInput(input({ ...valid, people: [], contacts: input().contacts, onCall: null })).people.length, 0);
});

test('validation error messages never repeat query contents, identities, unknown keys or contact values', () => {
	const secret = 'PRIVATE_INPUT_SHOULD_NEVER_APPEAR';
	for (const value of [
		{ ...input(), [secret]: true },
		input({ jql: secret.repeat(200) }),
		input({ people: [person({ email: secret })] }),
		input({ people: [person({ entraObjectId: secret })] }),
		input({ onCall: secret }),
	]) {
		assert.throws(() => parseSpaceInput(value), (error: unknown) => {
			assert.ok(error instanceof SpaceInputError);
			assert.ok(!error.message.includes(secret));
			return true;
		});
	}
});
