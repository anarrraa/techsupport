import type { SpaceId, SpaceInput } from '@backend/spaces/spaces.ts';

const LEVELS = ['L2', 'L3', 'L4', 'L5'] as const;
const optional = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/**
 * Adds the people of an escalation directory (config/escalation.json) to a space draft. People already in the
 * draft (same handle, Jira or Entra id) retain their handle and gain missing identities. An empty L2–L5 or
 * on-call slot takes the directory's choice for this project. Conflicts fail before changing the draft;
 * the server validates everything again on save.
 */
export function mergeDirectory(input: SpaceInput, json: string, id: SpaceId, max = 100) {
  const directory: unknown = JSON.parse(json);
  const people = (directory as { people?: unknown })?.people;
  if (!people || typeof people !== 'object' || Array.isArray(people)) throw new Error('The JSON has no "people" object');
  const all = input.people.map(p => ({ ...p }));
  const handles = new Map<string, string>();
  let added = 0;
  for (const [handle, entry] of Object.entries(people)) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const person = {
      handle, name: optional(e.name) ?? handle, email: optional(e.email)?.toLowerCase() ?? null,
      jiraAccountId: optional(e.jiraAccountId), entraObjectId: optional(e.entraObjectId)?.toLowerCase() ?? null,
    };
    const matches = all.filter(p => p.handle === person.handle
      || (person.jiraAccountId && p.jiraAccountId === person.jiraAccountId)
      || (person.entraObjectId && p.entraObjectId?.toLowerCase() === person.entraObjectId));
    if (matches.length > 1) throw new Error('Directory identities conflict with the draft');
    const existing = matches[0];
    if (existing) {
      if ((existing.jiraAccountId && person.jiraAccountId && existing.jiraAccountId !== person.jiraAccountId)
        || (existing.entraObjectId && person.entraObjectId && existing.entraObjectId.toLowerCase() !== person.entraObjectId)) {
        throw new Error('Directory identities conflict with the draft');
      }
      existing.email ??= person.email;
      existing.jiraAccountId ??= person.jiraAccountId;
      existing.entraObjectId ??= person.entraObjectId;
      handles.set(handle, existing.handle);
    } else {
      if (all.length >= max) throw new Error('Directory exceeds the space people limit');
      all.push(person);
      handles.set(handle, handle);
      added++;
    }
  }
  const known = (handle: unknown) => typeof handle === 'string' ? handles.get(handle) ?? (all.some(p => p.handle === handle) ? handle : null) : null;
  const project = ((directory as { projects?: Record<string, Record<string, unknown>> }).projects ?? {})[id] ?? {};
  const contacts = { ...input.contacts };
  for (const level of LEVELS) contacts[level] ??= known(project[level]);
  return {
    input: { ...input, people: all, contacts, onCall: input.onCall ?? known((directory as { onCall?: unknown }).onCall) },
    added,
  };
}
