import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeDirectory } from '../../../src/features/spaces/space-directory.ts';
import type { SpaceInput } from '../../../../src/spaces/spaces.ts';

const empty = (): SpaceInput => ({ name: 'Demo', jql: 'project = DC', people: [], contacts: { L2: null, L3: null, L4: null, L5: null }, onCall: null, revision: 0 });
const person = { handle: 'existing', name: 'Synthetic', email: null, jiraAccountId: 'jira-a', entraObjectId: null };

test('matching identities fill draft gaps and project contacts use the retained handle', () => {
  const draft = { ...empty(), people: [person] };
  const merged = mergeDirectory(draft, JSON.stringify({ people: { imported: { name: 'Other label', jiraAccountId: 'jira-a', entraObjectId: 'id-a' } }, projects: { DC: { L2: 'imported' } } }), 'DC');
  assert.equal(merged.input.people.length, 1);
  assert.equal(merged.input.people[0].entraObjectId, 'id-a');
  assert.equal(merged.input.contacts.L2, 'existing');
  assert.equal(draft.people[0].entraObjectId, null);
});

test('capacity overflow and conflicting identities fail without partial changes', () => {
  const draft = { ...empty(), people: [person] };
  assert.throws(() => mergeDirectory(draft, JSON.stringify({ people: { next: { jiraAccountId: 'jira-b' } } }), 'DC', 1), /people limit/);
  assert.throws(() => mergeDirectory(draft, JSON.stringify({ people: { existing: { jiraAccountId: 'jira-b' } } }), 'DC'), /conflict/);
  assert.deepEqual(draft.people, [person]);
});
