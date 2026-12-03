# PRD: Reminder spaces — DC, Shunkhlai, APU

Authorized: 2026-11-17. The user requested three independently configured
spaces and will supply the contracts so their SLA matrices can be extracted.

## First increment: configuration drafts

- Offer exactly three internal reminder spaces: `DC`, `SHT` (Shunkhlai),
  `APUT` (APU). Each has its own editable name, JQL, people, L2-L5 contact
  references, and optional on-call contact.
- Store configuration in the private database, not environment variables or
  tracked JSON. Credentials stay in the existing secret configuration.
- Show safe project-scoped suggested JQL for an unsaved space. Distinguish
  these unsaved defaults from persisted settings; GET must not write data.
- Only the existing superadmin may read or edit these settings. Loopback-only
  development retains the existing developer-admin behavior. Adding a space
  person grants neither application login nor permission to view another space.
- A person has a stable space-local handle, name, and optional work email,
  Jira account id and Entra object id. Incomplete identities are allowed in a
  draft and clearly marked as incomplete. No identities are inferred.
- L2-L5 and on-call references must name a person in that space. Removing a
  referenced person requires clearing/reassigning the contact in the same save.
- Validate bounded field sizes, at most 100 people per space, duplicate handles,
  Jira identities and Entra identities, and malformed identifiers. Do not echo
  private input in validation errors or public logs.
- Require the revision last read when saving. Concurrent edits fail with 409
  instead of overwriting another administrator's work. Bound database reads and
  request bodies. Database failures are visible and never replaced with fake data.
- Preserve the existing MN/EN interface, responsive layout, error/retry states,
  accessible labels and keyboard controls. A save means configuration was
  persisted, never that a Jira query or Teams delivery was verified.

## Delivery and contract gate

All three settings remain drafts in this increment. Saving a draft does not
change `JIRA_JQL`, the private escalation directory, recipient allowlist,
escalation state, scheduled workflow or Teams delivery. There is no activation
control, live Jira query test, new access-isolation model, or live send here.

Before a later delivery cutover:

1. Extract each supplied contract into `sla-matrix.md`: first response,
   resolution, cumulative L2-L5 marks, priority mapping, working calendar,
   holidays and off-hours routing. Record ambiguities for the user; do not guess
   that SHT/APUT share DC thresholds. JSM remains the runtime SLA authority.
2. Validate each project's JSM metrics and bounded JQL results; prevent results
   outside the intended project and duplicate delivery across overlapping scopes.
3. Verify supplied Jira-to-Entra identities, required escalation contacts and
   recipient rollout gate. First-response messages retain per-ticket vendor
   participant routing among the configured people.
4. Integrate database configuration with the scheduled runner, preserve global
   ticket/level escalation state, and seed newly added backlogs before enabling.

## Acceptance for the first increment

Three distinct drafts can be loaded and independently saved; invalid or stale
saves and non-admin access are rejected. The UI describes contract review and
delivery as pending. Root tests/typecheck/build and frontend tests/typecheck/build
pass. Disposable PostgreSQL verifies persistence and revision conflicts when
available. Deployment and live Jira/Teams verification remain separate evidence.
