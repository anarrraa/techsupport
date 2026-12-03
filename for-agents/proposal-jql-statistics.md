# Proposed direction: named Jira queries and detailed statistics

Discussed 2026-11-17. The user proposed a `jql/` catalog organized by DC,
Shunkhlai and APU, APIs discoverable from that catalog, and detailed per-person
SLA/comment statistics. This is design context, not evidence that analytics or
new Jira collection is implemented. It does not enable reminder-space drafts.

## Shared source, separate features

One Jira/JSM integration supplies two consumers: Teams reminders/escalation and
web statistics. Keep fetching/normalization shared; Teams delivery must not be
triggered by a web statistics request. JSM remains the SLA authority.

Suggested layout (proposal, not existing paths):

```text
src/jql/common/          reusable named query builders and parameter validation
src/jql/dc/              DC query catalog
src/jql/shunkhlai/       SHT query catalog
src/jql/apu/             APUT query catalog
src/statistics/          metric definitions and deterministic aggregation
```

A catalog entry identifies a query, its purpose, allowed parameters, and output
contract. Avoid duplicating identical JQL across three catalogs: share builders
and bind the intended project in the server. Private person identities, queries
containing them, and secrets stay out of this public repository.

Draft space configuration remains the private source for people/contact mapping.
Before connecting the catalog, decide how the currently editable full draft JQL
becomes a custom filter or a named preset; do not maintain two independent
authoritative query definitions. The existing three projects share a Jira site;
calling them tenants does not itself provide access isolation.

## Proposed API shape

- `GET /api/spaces/:id/queries`: permitted query ids, descriptions, supported
  parameters; no arbitrary Jira credentials or private JQL text.
- `GET /api/spaces/:id/statistics/sla?from=...&to=...`.
- `GET /api/spaces/:id/statistics/people?from=...&to=...`.
- `GET /api/spaces/:id/statistics/comments?from=...&to=...`.

Bind the authorized project server-side and validate bounded periods, filters,
page sizes, result caps, concurrency and retry waits. Never accept arbitrary
client JQL as an unrestricted statistics endpoint. Current drafts are visible
only to the superadmin; any broader statistics readership requires explicit
server-side authorization on every query/export, not a client-only space picker.

## Definitions before implementation

- **Responsibility:** distinguish assignee (currently triage), vendor request
  participant (current reminder target), and comment author. A participant is
  not proof that person caused a breach. Counts can be attributed to current
  participation, but historical ownership needs time-indexed changes; otherwise
  mark it unknown rather than applying today's assignee to a past month.
- **SLA:** separate ongoing first-response breaches, ongoing resolution breaches
  and completed breached cycles. Over-target working minutes come from JSM
  `remainingTime`, elapsed working minutes from JSM `elapsedTime`; never infer
  them from issue-created/updated timestamps. Confirm per-project contract
  values against the supplied documents before escalation changes.
- **Comments:** define public customer-facing replies vs internal notes,
  vendor vs client authors, automation exclusion, UTC/reporting timezone and
  author-attribution policy. JQL selects requests; complete per-author counts
  require bounded comment collection, comment ids, authors and timestamps.
  Current reminder metadata alone is not a complete comment history.
- **History:** define point-in-time observations vs historical events, freshness,
  known/missing data, coverage and denominators. The current latest-snapshot
  monthly report is not complete historical contractual compliance. Backfill
  and change history must be separately designed and verified.
- **Privacy/storage:** current snapshots deliberately omit people/comments.
  Detailed analytics requires its own approved private data model, retention,
  authorized readers and collection requirements. Prefer metadata sufficient for
  counts; comment bodies are unnecessary for comment-volume statistics. No
  Jira-controlled content may be sent to a model.

## Next decision

Review the contracts first, then define the first statistics acceptance set:
per-space Jira-authoritative breach counts/working minutes, per-person current
participation counts, and comment-author counts over a selected period with
explicit coverage. Record a PRD/roadmap before implementing collection or APIs.
