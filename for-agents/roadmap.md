# MVP completion roadmap

Last reviewed: 2026-12-04

## Goal

Ship the contract-based First Response SLA reminder described in
`for-agents/prd-priority-sla-reminders.md` as a production-verified workflow. Jira
Service Management remains the source of truth for SLA state and calendar
calculations. This roadmap tracks release readiness; the PRD tracks product
requirements.

## Current verdict

**Baseline implemented; production MVP acceptance remains open. Teams bot has
verified live delivery; dashboard database integration is locally verified.**

The Jira and SLA blockers that masked each other are cleared: `JIRA_JQL` is
scoped to DC and the integration account reads SLA data. Local acceptance
commands pass, dry-run output is aggregate-only, and release-critical workflow
branches are covered.

What is left for the MVP is external verification, not code: a controlled
Jira-to-Teams delivery and observed scheduled runs (milestones 3 and 4).

The V2 personal-bot and escalation code landed on 2026-09-07. Live delivery
was recorded on 2026-09-08; on 2026-11-03, scheduled run
[41598181147](https://github.com/anarrraa/techsupport/actions/runs/41598181147)
succeeded and logged 3 direct messages to 3 recipients and one L2 crossing.
This verifies transport execution, not recipient-side rendering or every
production SLA/calendar acceptance check. Historical unchecked prerequisites
below must not be read as proof they are still absent.

Whole-project review, 2026-12-04: the pending live DC/SHT/APUT dashboard,
superadmin history and table-based UI were reviewed alongside the reminder,
escalation, integrations, auth, database and documentation-chat paths. Confirmed
correctness/privacy/timeout/import findings were fixed. Root 273 and frontend
28 tests pass; both typecheck/build and clean installs pass; dependency audits
report zero vulnerabilities. This is local evidence on `feat/vercel-hosting`,
with the user authorizing its push; it does not close production acceptance.
[Review and fixes](plan/phase-6-reporting-acceptance/reports/2026-12-04-project-review.md).

## End state and phases — set 2026-11-06

**End state.** One internal "Tech Success" system for the Zerotech support team:

1. A scheduled workflow reads Jira SLA state and reminds/escalates (L2-L5) in
   Teams, by channel post and personal bot message. Production verified.
2. One internal web app, behind Microsoft Entra login for staff only:
   monthly SLA dashboard with PDF/Excel export, the client support report
   generator, and a chat that answers from `documents/` (RAG).
3. Hosted and running unattended: backend + frontend, Postgres with pgvector,
   snapshot capture from every scheduled run.

Jira stays the only SLA authority throughout. Client login, live operations
telemetry, and Jira-backed chat answers are not part of the end state.

**Phases.** Scope per phase and completion reports: `plan/`. "Human" = blocked on an admin, the client, or the user, not on code;
those run alongside the code phases.

| # | Phase | Kind | Done when | Detail |
| --- | --- | --- | --- | --- |
| 0 | Clean slate: gitignore `documents/`, commit current work, rotate `TEAMS_BOT_APP_PASSWORD` (`f`/`fd` removed 2026-11-16) | User | Clean `git status`, password rotated | "Restructure + documentation chat", TODO.md |
| 1 | MVP production acceptance: JSM goals/calendar/metric confirmed, controlled live delivery, 4 scheduled runs observed | Human | MVP definition of done all checked | Milestones 3-4 |
| 2 | Restructure: backend feature folders, frontend `features/`, shared types | Code | Same test counts pass after each move | 2.1-2.3 |
| 3 | Documentation chat (pgvector RAG, Vertex) | Code + user GCP | Real questions answered with correct sources | 3.1-3.6, `prd-docs-chat.md` |
| 4 | Bot production: catalog publish, Graph consent, GitHub OIDC, escalation directory, seeded state, two-person staged run, Low L5 answer, fortnight of window data | Human | V2 milestone 2 all checked | V2 milestones 1-2, TODO.md |
| 5 | Hosting + auth: PRD for Entra login; host chosen; deploy app + DB; scheduled capture writes to it | Code + user decision | Staff log in to the hosted app; a scheduled run's snapshot appears | 5.1-5.5, `prd-hosting-auth.md` |
| 6 | Reporting acceptance: browser/keyboard check, real client export through the UI, staff side-by-side review, `Time to first response` format | Human + code fixes | Support staff sign off one month's reports | "Internal reporting completion", "Client support report generator" |
| 7 | Multi-project reminders: DC + SHT (Shunkhlai) + APUT (APU) in one run | Human + small code | One scheduled run covers all three with no guessed contact or threshold | `plan/phase-7-multi-project/` |

Order: 0 → 2 → 3 → 5 → 6 for code; 1 and 4 run in parallel as soon as the
people they wait on are available. Phase 5 must precede any exposure of chat
or reports beyond localhost.

Open decisions (record answers here):

- Host for phase 5: **decided 2026-11-07** — Cloud Run (one container, Express
  serves API + frontend) + Cloud SQL Postgres with pgvector; Entra ID OIDC login
  restricted to one group. `prd-hosting-auth.md`.
  2026-11-09: the group is replaced by an in-app team list managed by a superadmin.
- Still open (user supplies at deploy): GCP project and region, Entra tenant,
  app registration (client id/secret), and the superadmin email.

## Evidence snapshot

| Check | Status | Evidence |
| --- | --- | --- |
| Toolchain matches pins | Pass | `scripts/verify-toolchain.mjs` exit 0 with Node 22.19.0 and npm 10.9.3 on 2026-12-04 |
| Clean local install | Pass | 2026-12-04: root `npm ci` installed 701 packages and frontend `npm ci` installed 170; Prisma client generated; both exit 0 |
| Dependency audit | Pass | 2026-12-04: root and frontend `npm audit --json` each report 0 vulnerabilities after compatible updates and targeted overrides |
| Unit and integration tests | Pass | 2026-12-04: `TEST_DATABASE_URL=<disposable> npm test`, 273 passed, 0 failed/skipped, including PostgreSQL snapshot/history, space concurrency and HTTP saved-PDF lifecycle. Frontend 28 passed. [Project review](plan/phase-6-reporting-acceptance/reports/2026-12-04-project-review.md) |
| Container + auth (local) | Pass | 2026-11-08 after the phase 5 review: `docker build` (node 22.19.0-slim, user `node`; Node < 22.18 fails the build); with a throwaway pgvector DB and fake auth env `/api/health` 200 (no DB), `/health` 200, `/api/monthly-report` and `/api/reports/2026-10` 401 without cookie, `/dashboard` 200, same-origin POST logout clears the cookie, cross-site 403; no auth env on `0.0.0.0` → exit 1. Root tests 207/206/1 skip, frontend 21. Not deployed; no real Entra login yet (5.5) |
| Docs chat live (Vertex + pgvector) | Pass with one miss | 2026-11-06: real `documents/` indexed into a throwaway pgvector DB with the user's GCP project (gcloud default); 6/7 known questions answered and cited correctly; logs counts-only. Re-checked after the review fixes the same day: index 2762 new then 0, 2 answers cited, no-answer question returned empty sources. Not yet on a shared database |
| Type checking | Pass | Root and frontend `npm run typecheck` exit 0 on 2026-12-04, pinned Node 22.19.0 / npm 10.9.3 |
| Production build | Pass | Root `npm run build` produced `dist/server.mjs`; frontend build exit 0 on 2026-12-04, pinned toolchain. Frontend main JS chunk about 761 kB, with Vite's size advisory; not deployment evidence |
| GitHub CI | Pass on reviewed branch | 2026-12-04: [47254911510](https://github.com/anarrraa/techsupport/actions/runs/47254911510) on `0fbc9d9` (`feat/vercel-hosting`) passed clean installs, root 269 passed / 4 opt-in DB skips, frontend 28 passed, typecheck/build. All 4 DB checks separately passed locally. Previous `main` evidence: [42498322105](https://github.com/anarrraa/techsupport/actions/runs/42498322105) |
| Reviewed branch Vercel check | Pass | 2026-12-04: Vercel's commit status is success on `0fbc9d9`; [deployment](https://vercel.com/anartuvshinjargalne-8937s-projects/techsupport-dashboard/2a9AxpDeGBgNon2PGbDUFrJzSd7T). This does not close authenticated production or staff acceptance |
| **Deployed to `main`** | Pass | PR #2 merged an earlier snapshot 2026-09-08 03:35 UTC; PR #3 merged the remaining 18 commits at 08:15 UTC. `main` now carries the twice-daily schedule, participant routing, and the trace tool |
| Escalation state seeded in the Actions cache | Pass | Run `34203911077` (`seed_only=true`) wrote the directory from the secret, recorded 7 crossed levels (L2:2 L3:3 L5:2), delivered **0** messages, and saved `escalation-state-34203911077` |
| Scheduled run verified in production | Pass | The dry-run immediately after reported `Scanned 26; 17 due, 9 not breached, 0 outside calendar, 0 awaiting window`, `0 request(s) crossed an escalation level` — the seed held — and `2 direct message(s) to 2 recipient(s)` with `11 withheld` by the rollout gate |
| Production logs are aggregate-only | Pass 2026-11-16 | Fixed: the reminder step's `env:` echo printed the `TEAMS_BOT_RECIPIENT_ALLOWLIST` *variable*, with a staff email in plaintext, in every run since 2026-09-09 (public repository). `d07445a` reads it from a secret; first run after, [43826030990](https://github.com/anarrraa/techsupport/actions/runs/43826030990), shows `***` and still withheld 5 recipients. Variable deleted; logs of all 653 earlier reminder runs deleted (`GET .../runs/<id>/logs` → 404). App output itself was aggregate-only throughout (fixed templates; no ticket-key pattern, Cyrillic, or `@`) |
| Scheduled reminder workflow (before) | Was failing | Runs `34075035131` (2026-09-07), `34005624863` (2026-09-06) and `33938369442` (2026-09-05) all exited 1 with `Missing required env var: TEAMS_WEBHOOK_URL`. The variable had been removed from the workflow env while `src/shared/config.ts` still required it. Fixed on `feat/teams-bot-escalation`; confirmed 2026-11-07 — see "Scheduled runs observed" |
| Scheduled runs observed | Pass 2026-11-16 | 94 consecutive `schedule` runs 2026-09-10 → 2026-11-13, all `success`, two per weekday (plus two `workflow_dispatch` runs on 2026-11-09, both `success`). First [34442164854](https://github.com/anarrraa/techsupport/actions/runs/34442164854), first in-window delivery [35566617736](https://github.com/anarrraa/techsupport/actions/runs/35566617736), latest [43440552277](https://github.com/anarrraa/techsupport/actions/runs/43440552277). Delivery counts last tallied 2026-11-07: 22 in-window runs delivered 74 direct-message legs, 0 failed; 42 zero-due runs sent nothing |
| Escalation state cache chain | Pass 2026-11-07 | 90 consecutive runs, [34204079955](https://github.com/anarrraa/techsupport/actions/runs/34204079955) → [42229509047](https://github.com/anarrraa/techsupport/actions/runs/42229509047), each restored the previous run's `escalation-state-<id>` and saved its own; zero misses |
| Dry-run dispatch 2026-11-07 | Not dispatched | Dry runs also save a new escalation-state cache entry (`Save escalation state` is `if: always()`; dispatch dry runs `34204079955` and `34208522918` did). Not allowed in this evidence pass |
| Scoped JQL correctness | Pass | On 2026-08-26 `JIRA_JQL` set to `project = DC AND statusCategory != Done AND assignee is not EMPTY` |
| Local production dry-run | Pass | On 2026-08-26 dry-run scans real DC issues and reaches SLA endpoint |
| JSM SLA read access | Pass | On 2026-08-26 `GET /rest/servicedeskapi/request/DC-844/sla` returns 200 OK (agent access granted) |
| First response metric name | Pass | On 2026-08-20 `GET /rest/api/3/field` lists `Time to first response`; `JIRA_FIRST_RESPONSE_SLA_NAME` matches it case-insensitively |
| Live Jira-to-Teams delivery | **Pass** (bot transport) | On 2026-09-08 a local live run delivered 3 escalation messages covering 7 real DC requests to the two pilot recipients, then re-ran and delivered nothing. The channel-webhook transport remains unattempted and is not configured |
| Escalation message quotes the right clock | Fixed 2026-09-08 | The first preview printed `0м хэтэрсэн` on escalation rows: it quoted the first-response clock on a message raised by the resolution clock, and a request past its resolution mark can have no first-response cycle at all. Escalation rows now read the resolution cycle and say `шийдэгдээгүй`; DC-811 went from `0м` to `158ц` |
| Overdue uses working hours | Pass | On 2026-08-26 `elapsedMinutes` from JSM used instead of clock time |
| Empty scan detection | Pass | User changed the behavior 2026-11-03: warn and succeed without sends; regression remains passing 2026-12-04 |
| V2 bot and escalation code | Live transport verified | Added 2026-09-07; live send recorded 2026-09-08 and successful scheduled delivery checked 2026-11-03 (run `41598181147`). Full rollout acceptance remains open |
| Live bot direct message from this codebase | **Pass** | On 2026-09-08 `npm run verify:bot -- <object-id>` printed `Bot Framework and Graph tokens acquired` then `Direct message delivered`. First message this codebase has ever sent. The full chain ran: client-credentials tokens for both scopes, catalog lookup by external id, install-for-user, personal chat lookup, activity post |
| Graph application consent | Pass | Implied by the run above: the Graph token was issued and the catalog and installation calls succeeded, so `AppCatalog.Read.All` and the installation permission are consented |
| First-response reminders route to participants | Pass | Changed 2026-09-08 on the user's instruction: the assignee is the triaging support team, the participants are who acts. A dry-run plans 6 recipients across the open DC requests with `unmappedRecipients: 0`. The three assignee-only support accounts are no longer in the directory and can no longer be messaged |
| Client contacts excluded from routing | Pass | The participants field on open DC requests holds 14 `atlassian` accounts and 9 `customer` accounts — the latter are Digital Concept's own people, including the reporter of every request. `src/shared/jira.ts` drops `accountType != 'atlassian'` at the adapter, so the client cannot reach routing; asserted at both the adapter and the router |
| Assignees resolvable to recipients | Superseded | The four agents on open DC requests — Uyanga, Unursaikhan, Delgertsetseg, Khulan — are in the directory as of 2026-09-08 with both their Jira account id and Entra object id, so a first-response breach now reaches the person who owes the reply. Before this, every such breach only raised `N breached request(s) have no assignee entry`, and the escalation chain fired above a first rung that had never been rung |
| Jira does not expose agent email addresses | Noted | `emailAddress` is absent for `accountType: atlassian` users, so `resolve:ids` cannot map an agent by email. Their Entra object ids were resolved by Graph display-name search instead; the directory keys on `jiraAccountId`, which Jira does expose |
| Recipient identifiers | Pass | Entra object ids for both pilot recipients recorded in `config/escalation.json` 2026-09-08. A first attempt used the app registration's own object id and Graph answered 404; that case now reports `unknown-recipient` with the distinction spelled out |
| Staged rollout gate verified end to end | Pass | On 2026-09-08 `npm run trace -- --allowlist` reported 2 recipients and 8 withheld. The same command had previously reported 10 recipients and 0 withheld: the variable is set on the repository but was absent from `.env`, so a local run had wider reach than a scheduled one, and `--allowlist` applied nothing without saying so. The flag now exits with an error when no allowlist is configured, and `.env` mirrors the deployed value |
| Jira reachable from GitHub Actions | Pass | Run `34185580185` (dispatch, `dry_run=true`, 2026-09-08) logged `Scanned 25; 5 due, 9 not breached, 0 outside calendar, 11 awaiting window` before stopping on the absent escalation directory — the Jira secrets and JQL variable resolve correctly in CI |
| Escalation directory reaches CI | Pass | `ESCALATION_DIRECTORY_JSON` secret set 2026-09-08 from the completed directory; the workflow writes it to `config/escalation.json` before the run |
| Escalation directory reaches CI (superseded) | Was | The 2026-09-08 dry-run failed with `Escalation config file not readable at config/escalation.json`. The repository is **public** and the directory names real people — emails, Jira account ids, Entra object ids — so committing it was the wrong fix. It is now gitignored and carried as the `ESCALATION_DIRECTORY_JSON` secret, which the workflow writes to that path before the run |
| Bot application id known | Pass | Read from the Azure portal 2026-09-08: `b76bcdfb-5a16-44c4-81e0-860780daa2da`, single tenant, one secret, activated. Recorded here deliberately: an application id and a tenant id are not secrets — the app id is substituted into every published Teams manifest and the tenant id is returned by any sign-in endpoint for the domain. Staff email addresses and Entra object ids are a different class and are kept out of tracked files |
| Package accepted by Teams | Fixed 2026-09-08 | The first upload was rejected: `Schema validation failed at 'packageName': Property "packageName" has not been defined and the schema does not allow additional properties`. Manifest 1.23 sets `additionalProperties: false`, and `packageName` — valid in 1.16, which this manifest was first written against — is not in it. Removed. Teams names the offending property exactly, so no local allowlist was added to duplicate that check |
| Teams app package built with the real id | Pass | On 2026-09-08 `npm run package:teams` produced `packages/sla-reminder-teams-app.zip` carrying that id as both manifest `id` and `botId`, `scopes: [personal]`, `isNotificationOnly: true` |
| Teams app published to the organisation catalog | Unknown 2026-11-07 | Catalog lookup and install succeed in every delivering run, but the code accepts a sideloaded entry when no `organization` one exists and the log does not say which. Teams admin to confirm. Earlier: administrator action; per-person custom upload only proved the path on 2026-08-20 |
| GitHub OIDC federated credential on the Entra app | Not configured | code path implemented and unit tested; 2026-11-07: `TEAMS_BOT_APP_PASSWORD` is set in every run, so the secret path is in use |
| `config/escalation.json` populated | Superseded | Object ids recorded 2026-09-08 ("Recipient identifiers"), secret set the same day; every run since writes it. 2026-11-07: delivering runs still warn 1-2 breached requests with no participant in the directory |
| **GitHub's cron misses the delivery windows** | Blocking, re-measured 2026-11-07 | Cron `0 1`/`0 6` UTC (09:00/14:00 Ulaanbaatar) since 2026-09-09, 84 runs: the 09:00 slot started 276-407 min late (median 302), the 14:00 slot 288-546 min late (median 376). Neither slot ever landed in its own window (0/42 each); the morning slot's delay put it in the afternoon window 22 times. 20 of 42 weekdays had no in-window run, including 9 straight (2026-10-14 → 10-26). The 546-min tail exceeds the 489 measured before, which by TODO.md's rule calls for an external trigger calling `workflow_dispatch` — user decision |
| GitHub's cron cannot meet the time-window requirement (before) | Measured 2026-09-09 | The 02:00 UTC run on 2026-09-09 never fired at all. Measuring every past `schedule` event against its cron time gives delays of 45, 46, 128, 130, 131, 135, 135, 154, 160, 168, 295, 357 and 489 minutes — a median around two hours and a tail past eight. A 10:23 Ulaanbaatar slot therefore lands at 12:23 typically and 18:23 at worst, outside the 09:00-12:00 window the team asked for. Moving the cron off the hour (`:00` to `:23`) did not help. `workflow_dispatch` is unaffected: every manual dispatch in this project started within seconds. The fix is an external trigger calling the dispatch API, not more cron tuning |
| Schedule set to the team's working rhythm | Changed 2026-09-08 | Twice a working day: `0 2 * * 1-5` and `0 7 * * 1-5`, which are 10:00 and 15:00 in Ulaanbaatar (UTC+8, no daylight saving since 2016). `REMINDER_DELIVERY_WINDOW_MINUTES` was raised to equal `REMINDER_REPEAT_MINUTES` in the same change: the gaps between these runs are 300 and 1140 minutes, both whole multiples of 60, so a 15-minute window would have reached only 25% of breaches and always the same 25% |
| Answered requests stop being reminded | Pass | Verified against live Jira 2026-09-08: 9 of 26 open DC requests have a completed first-response cycle and are excluded by `selectReminderTickets` before any window logic. Replying inside or outside the SLA both end the reminders; only an `ongoing` cycle is eligible |
| Schedule matches the delivery-window design | Superseded 2026-09-08 | The schedule was `0 0 * * *`. A daily run advances elapsed-since-breach by 1440 minutes and `1440 % 60 == 0`, so `isReminderWindow` returned the same verdict for a given ticket on every run: breaches whose age mod 60 fell outside the 15-minute window were **never** reminded, permanently, not occasionally. Reproduced against `src/reminder/sla.ts`: offsets 20 and 47 answered `no` on seven consecutive days; at `*/15 * * * *` every offset is reminded once an hour |
| Delivery path matches a working bot in this tenant | Pass | On 2026-09-08 the Graph install + chat + activity sequence was taken from `zero/goOrange`'s production edge function rather than designed here |
| Resolution metric present on DC requests | Pass | On 2026-09-07 a local dry-run scanned 28 DC requests and read the escalation clock on enough of them to select 9 crossings (L2:4, L3:3, L5:2) |
| Bot dry-run is aggregate-only | Pass | On 2026-09-07 the dry-run output named no request, assignee, or object id |

Update this table when newer evidence supersedes it. Do not mark an external
integration complete from code inspection or a local mock alone.

## Implemented baseline

- [x] Paginated Jira enhanced JQL search with result and page caps.
- [x] Paginated JSM SLA lookup with bounded concurrency.
- [x] Ongoing, breached, unpaused, in-calendar SLA selection.
- [x] Stateless reminder delivery windows with 60/15 minute defaults.
- [x] Priority and overdue ordering, followed by assignee grouping.
- [x] Deterministic Teams text generation and message chunking.
- [x] Jira and Teams request timeout and retry helper.
- [x] Optional aggregate-only Gemini prompt input.
- [x] GitHub Actions schedule and concurrency group.
- [x] OIDC/WIF wiring for optional Vertex authentication.
- [x] Local secret and service-account files ignored by Git.
- [x] Unit coverage for core adapters and pure policies.

## Milestone 1: clear release blockers

Complete these tasks before any feature expansion.

- [x] Make clean installation pass on GitHub Actions.
  - Reproduce with the exact Linux Node and npm versions used by the workflow.
  - Regenerate or correct `package-lock.json` with the chosen npm version.
  - Pin and print the package-manager version in CI so local and hosted checks agree.
  - Acceptance: a new `ci.yml` run reaches and passes test, typecheck, and build.
- [x] Make dry-run output aggregate-only.
  - Replace the returned `developers: string[]` with `developerCount: number`.
  - Ensure logs and workflow output contain no assignee, ticket key, summary, URL,
    status, or other Jira-controlled text.
  - Acceptance: a workflow-level test proves that dry-run skips Teams and exposes
    counts only.
- [x] Add orchestration tests for the release-critical branches.
  - No due tickets produces no Teams request.
  - Dry-run produces no Teams request.
  - Multiple message chunks are posted in order.
  - Teams failure fails the workflow visibly.
  - Gemini failure falls back to deterministic copy and does not block delivery.

## Milestone 2: harden external-call and input safety

- [x] Bound every wait in the external-call path.
  - Cap `Retry-After` delays instead of sleeping for an arbitrary server value.
  - Add a timeout around optional Gemini generation, or remove Gemini from the MVP.
  - Acceptance: tests cover an excessive `Retry-After` and a stalled intro writer.
- [x] Fail closed on production ticket scope.
  - Require an explicit project-scoped `JIRA_JQL` outside local dry-run use.
  - Acceptance: production configuration without `JIRA_JQL` is rejected.
- [x] Complete Jira adapter edge-case coverage.
  - Exact `JIRA_MAX_RESULTS` truncation and `truncated=true`.
  - Configured SLA metric absent from every scanned ticket.
  - SLA page cap exhaustion and mixed present/absent metrics.
  - Actual SLA lookup concurrency ceiling.
- [x] Complete message-safety coverage.
  - Neutralize renderer-sensitive angle brackets and link-like Jira text.
  - Verify every ticket appears exactly once across chunks.
  - Verify all produced messages stay within `TEAMS_MAX_MESSAGE_CHARS`.

## Milestone 3: verify production configuration

These checks require the real Jira, Teams, GitHub, and optional Google Cloud
environments. Record only names and outcomes; never copy secret values into this
document or CI logs.

- [x] Point `JIRA_JQL` at a service desk project that exists.
  - Set 2026-08-26: `project = DC AND statusCategory != Done AND assignee is not EMPTY ORDER BY priority DESC, updated ASC`. Dry-run scans real DC issues.
- [x] **Decide what an empty scan should mean.** User chose warn and succeed
      on 2026-11-03. Zero tickets now returns aggregate zero counts and no
      channel or bot sends. Workflow regression test passes. Jira errors and
      missing configured metrics on non-empty scans still fail visibly.
- [ ] **Make the resolution clock pause while waiting on the client.** Diagnosed
      2026-09-08; `npm run trace` reports `paused clocks: first response 0,
      resolution 0` and `statuses in play: Open=26`.

      The cause is a workflow gap, not an SLA setting. All nine Mongolian request
      types on service desk 69 — Доголдол, Сайжруулалт, Мэдээлэл өгсөн,
      Үйлчилгээ үзүүлсэн, Шинэ хөгжүүлэлт, Бусад, Дараах төлбөрт өөчлөлт,
      Төлөвлөгөөт ажил, Өөрчлөх хүсэлт — map to issue type **10138
      `Ask a question`**, whose workflow offers only `Open`, `In Progress`,
      `Resolved`, `Reopened`, `Closed`. There is no waiting status to move a
      request into, so a pause condition has nothing to match. The project does
      define `Waiting for customer`, `Waiting for support`, `Waiting for
      approval` and `Pending`, and issue type 10193 `[System] Service request`
      already carries the JSM set — but nothing uses it.

      Fix by editing the `Ask a question` workflow rather than remapping the
      request types: editing applies to the 26 open requests immediately, where
      a remap would only affect new ones. Check which projects share the
      workflow before editing, and copy it if it is shared.

      1. Add the existing `Waiting for customer` status to that workflow, with
         transitions in from `Open` and `In Progress` and back to `In Progress`.
      2. Add it to **Pause on** for `Time to resolution` only.
         `Time to first response` should not pause: while that cycle runs, the
         client has had no reply at all, which is exactly what the reminder is
         for.
      3. Automate the transition so it does not depend on habit — a public agent
         comment moves the request to `Waiting for customer`, a customer comment
         moves it back.
      4. Confirm with `npm run trace`: `paused clocks` stops reading 0 and the
         elapsed figures drop, because changing a metric's conditions makes JSM
         recalculate.

      No code change: `src/reminder/sla.ts` and `src/escalation/escalation.ts` already
      exclude a paused cycle, with tests. The application must not second-guess
      Jira's clock (`AGENTS.md`).
- [ ] Confirm JSM First Response goals match `for-agents/sla-matrix.md`.
  - Evidence 2026-11-07: not checked — no Jira credentials were available to
    this agent, and Actions logs carry no goal durations by design. Jira
    read-only pass needs the user, or a JSM admin to read the SLA goals.
    [Report](plan/phase-1-mvp-acceptance/reports/2026-11-07-evidence.md).
- [ ] Confirm the JSM calendar is Mon-Fri 09:00-18:00 with correct holidays.
  - Evidence 2026-11-07: indirect only. Across 84 scheduled runs, due requests
    were never `outside calendar` at 13:37-15:48 local and always were at
    18:49-23:07 local. Opening hour, 18:00 close, and holidays unconfirmed; same
    blocker as above (user or JSM admin).
- [x] Confirm `JIRA_FIRST_RESPONSE_SLA_NAME` exactly matches the production metric.
  - Confirmed 2026-08-20 through `GET /rest/api/3/field`, which lists SLA metrics
    without needing agent permission. The instance defines `Time to first
    response`, `Time to resolution`, `Time to close after resolution`, and `Time
    to review normal change`. Metrics are named by purpose, not by duration, so a
    single configured name is correct for every priority.
- [x] Confirm the integration account can search the scoped project and read SLAs.
  - Confirmed 2026-08-26: agent access granted on DC project. `GET
    /rest/servicedeskapi/request/DC-844/sla` returns 200 OK with full SLA data
    including `elapsedTime` (working-hours elapsed time from JSM).
- [ ] Confirm the Teams webhook accepts the payload and renders escaped text.
  - The webhook is now optional; a bot-only deployment skips this check.
  - Evidence 2026-11-07: `TEAMS_WEBHOOK_URL` is empty in all 88 runs since
    2026-09-09; the deployment is bot-only. N/A if the user accepts bot-only
    delivery for the MVP (see MVP definition of done); left unchecked until
    that decision. [Report](plan/phase-1-mvp-acceptance/reports/2026-11-07-evidence.md).
- [x] Confirm required GitHub secrets and variables are configured.
  - Configured 2026-09-08. The repository had **none** of either, so the nightly
    schedule could never have worked regardless of the webhook break.
    Secrets: `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`. Variables:
    `JIRA_JQL`, `JIRA_FIRST_RESPONSE_SLA_NAME`, `JIRA_RESOLUTION_SLA_NAME`,
    `TEAMS_BOT_APP_ID`, `TEAMS_BOT_TENANT_ID`, `TEAMS_BOT_RECIPIENT_ALLOWLIST`.
    Still missing: `TEAMS_BOT_APP_PASSWORD` as a secret, or the OIDC federated
    credential in its place.
- [x] Confirm `JIRA_RESOLUTION_SLA_NAME` exactly matches the production metric.
  - `GET /rest/api/3/field` listed `Time to resolution` on 2026-08-20, which is
    the configured default; confirm it is the metric JSM actually attaches to DC
    requests.
  - Confirmed 2026-11-07: the variable is `Time to resolution` in every run, and
    all 22 in-window scheduled runs since 2026-09-10 selected escalation
    crossings (L2-L5) from that clock on DC requests. A missing configured clock
    fails the run visibly (unit test `fails visibly when no ticket carries the
    escalation clock`); none failed. [Report](plan/phase-1-mvp-acceptance/reports/2026-11-07-evidence.md).
- [x] If Gemini is enabled, confirm WIF, Vertex IAM, region, and model access.
  - N/A 2026-11-07: `REMINDER_USE_LLM_INTRO` is empty in all 88 runs since
    2026-09-09, so the Google auth step is skipped and no model is called.
- [ ] Run `workflow_dispatch` with `dry_run=true` and verify aggregate-only output.
  - Evidence 2026-11-07: dispatch dry runs `34204079955`, `34208522918`,
    `34319541377`, `34328562958` printed aggregate-only app output, **but** the
    step's `env:` echo prints the `TEAMS_BOT_RECIPIENT_ALLOWLIST` variable, one
    entry of which is a staff email in plaintext — in all 88 runs since
    2026-09-09, on a public repository. Fix needs a `.github/` change (carry the
    allowlist as a secret, or list object ids) and deleting the old run logs —
    user. No new dispatch was made: dry runs also save a new escalation-state
    cache entry (`if: always()`), which this pass was not allowed to write.
    [Report](plan/phase-1-mvp-acceptance/reports/2026-11-07-evidence.md).

## Milestone 4: controlled rollout

- [ ] Create or identify one controlled Jira request for each relevant SLA state:
  due, paused, outside calendar, and not breached.
  - Evidence 2026-11-07: open; needs a Jira write or a Jira reader (user / Jira
    admin). `paused` cannot exist until the pause workflow above is fixed.
- [ ] Run a dry-run and compare aggregate selection with Jira.
  - Evidence 2026-11-07: open; no Jira credentials available to this agent (user).
- [ ] Run one controlled live delivery and verify Teams content and links.
  - Evidence 2026-11-07: delivery done (bot, 2026-09-08 local; dispatch
    [34329397461](https://github.com/anarrraa/techsupport/actions/runs/34329397461) delivered 5; 22 scheduled runs
    delivered since). Content and links still need a pilot recipient to look
    (user).
- [ ] Verify a no-due run posts nothing.
  - Evidence 2026-11-07: 42 scheduled runs had `0 due` and sent nothing
    (`notified:false`, `directMessageCount 0`), but every one was also outside
    the delivery window, so the window gate stopped them first. Still needs one
    in-window run with zero due; unit test `does not post to Teams when no
    ticket is due` passes in every run.
- [x] Observe at least four consecutive scheduled runs. Observed 2026-11-07:
      84 consecutive scheduled runs, 2026-09-10 to 2026-11-06, all `success`,
      exactly two per weekday. [Report](plan/phase-1-mvp-acceptance/reports/2026-11-07-evidence.md).
- [x] Verify the schedule does not repeat a reminder needlessly. Superseded
      2026-09-08: the workflow runs twice a working day, so the schedule is the
      cadence and the delivery window is deliberately open. A narrow window on a
      sparse schedule reached only 25% of breaches, always the same 25%.
- [x] Record the successful GitHub run URLs in the evidence snapshot. Done
      2026-11-07: "Scheduled runs observed" and "Escalation state cache chain"
      rows. [Report](plan/phase-1-mvp-acceptance/reports/2026-11-07-evidence.md).
- [ ] Update the PRD status from `implemented baseline` to `production verified`.

## MVP definition of done

The MVP is done only when all of the following are true:

- [ ] Milestones 1 through 4 are complete.
- [x] `npm ci`, `npm test`, `npm run typecheck`, and `npm run build` pass locally
  and in GitHub Actions.
  - Evidence 2026-11-16: CI [42498322105](https://github.com/anarrraa/techsupport/actions/runs/42498322105) on `main`
    `02c38bd` passed (2026-11-08), and the 10 scheduled reminder runs since,
    which run the same `npm ci`, all succeeded. Local: all four exit 0 on
    2026-11-08 (207 tests, 206 pass, 1 opt-in skip), Node 26 / npm 11 rather
    than the pinned toolchain. Earlier failure [42360929976](https://github.com/anarrraa/techsupport/actions/runs/42360929976) was the
    lockfile, fixed by `a469bdb`.
    [Report](plan/phase-1-mvp-acceptance/reports/2026-11-16-evidence.md).
- [x] Dry-run and ordinary operational logs contain aggregate counts only.
  - Evidence 2026-11-16: app output aggregate-only in every run; the allowlist
    echo is masked since `d07445a` and earlier logs are deleted (evidence
    snapshot, "Production logs").
    [Report](plan/phase-1-mvp-acceptance/reports/2026-11-16-evidence.md).
- [ ] All external calls and retry waits are bounded.
- [ ] A controlled Jira-to-Teams delivery has succeeded.
  - Evidence 2026-11-07: succeeded through the personal bot (see Milestone 4);
    the channel webhook was never configured. Whether bot delivery satisfies
    the MVP item is the user's call — left unchecked rather than guessed.
- [ ] Scheduled execution has been observed without duplicate 15-minute posts.
  - Evidence 2026-11-07: vacuous for the channel — no channel post was ever
    made (webhook unset, `messageCount 0` in every run). Bot direct messages do
    repeat a level to pilot recipients while the allowlist withholds sibling
    legs (V2 milestone 2 note). 84 scheduled runs, at most one in-window run per
    weekday, at least four hours apart. Left unchecked pending the same
    bot-vs-webhook decision as above. [Report](plan/phase-1-mvp-acceptance/reports/2026-11-07-evidence.md).
- [ ] Production Jira SLA goals, calendar, metric name, and priority mapping are
  confirmed.
- [ ] No secret, token, ticket content, or personal data is present in Git history
  or GitHub Actions logs.
  - Evidence 2026-11-16: Actions logs fixed — the allowlist email is masked
    since `d07445a` and all earlier reminder run logs are deleted. Still
    unchecked: Git history not re-audited, and `TEAMS_BOT_APP_PASSWORD` (pasted
    into a chat transcript) is not rotated.

## V2 milestone 1: personal Teams bot delivery path

Scope: the direct-message transport only. Escalation levels, the contact
directory, and off-hours routing stay blocked on the open decisions in
`for-agents/brd-teams-bot-escalation.md`. Do not implement them here.

### Verified delivery mechanism

A one-to-one direct message was delivered end to end on 2026-08-20 from a local
shell with no hosted endpoint and no inbound request handling, which is the
property the scheduled workflow needs.

| Check | Status | Evidence |
| --- | --- | --- |
| Graph app-only chat message | Rejected | `POST /chats/{id}/messages` has no usable application permission; `ChatMessage.Send` is delegated-only |
| Bot Connector token, single tenant | Pass | client-credentials token issued against the tenant authority for the Bot Framework scope |
| Azure Bot resource | Pass | free tier, single-tenant, Teams channel enabled, messaging endpoint left empty |
| Conversation create without a bot resource | Fail, expected | `401 Authorization has been denied for this request` |
| Conversation create without a personal install | Fail, expected | `403 Bot is not installed in user's personal scope` |
| Direct message delivery | Pass | recipient confirmed the message in Teams on 2026-08-20 |
| Auto-install for other recipients | Not attempted | needs an organisation catalog publish and admin consent |
| Secretless GitHub OIDC credential | Not attempted | single-tenant authority makes it viable; untested |

Multi-tenant bot creation was deprecated after 2025-07-31, so single tenant is
the only supported app type. Cost is not a factor: the bot runs on the free tier
and Teams is a standard channel with unmetered messages.

### Prerequisites established

- [x] Azure subscription available to the integration owner.
- [x] Entra app registration, single tenant, secret held outside the repository.
      Recorded 2026-09-08: **SLA Reminder Bot**, application (client) id
      `b76bcdfb-5a16-44c4-81e0-860780daa2da`, tenant `376a710f-b223-451f-ba55-efc974d8716c`,
      supported account types "My organization only", one client secret, state
      Activated. Neither the registration's own object id nor goOrange's app id
      belongs in any of this project's configuration.
- [x] Azure Bot resource on the free tier with the Teams channel enabled.
- [x] Notification-only Teams app package scoped to personal chats.
- [x] Application installed in one personal scope by custom app upload.

### Implementation, 2026-09-07

The transport, the escalation policy, the directory resolver, the state store,
and the workflow wiring are implemented and unit tested. Nothing here is
production evidence: no message has been sent from this codebase.

| Module | What it owns |
| --- | --- |
| `src/shared/teams-bot.ts` | Bot Connector token (client secret or GitHub OIDC), conversation create, activity post, distinct 403 reasons |
| `src/escalation/escalation.ts` | `for-agents/sla-matrix.md` section 2 thresholds and section 3 routing, pure |
| `src/escalation/escalation-config.ts` | `config/escalation.json` schema, load-time referential integrity, contact resolution that fails visibly |
| `src/escalation/escalation-state.ts` | highest level notified per ticket, restored and saved through `actions/cache` |
| `src/escalation/direct-messages.ts` | who gets which message, pure |

Decisions taken during implementation, both recorded because neither was settled
by the contract:

- The escalation clock reads the JSM **resolution** metric, not elapsed time
  since the first-response breach. Both metrics come from the same SLA response,
  so the escalation clock costs no extra request.
- Low L5 has no clock mark in the contract ("only if SLA breached"), so Low never
  escalates past L4. Escalating an executive on a guessed threshold is worse than
  not escalating. **Needs client confirmation.**

Known behavioural limit: JSM pauses the first-response clock outside calendar
hours, so `withinCalendarHours` is false off-hours and the first-response direct
message is only sent inside working hours. Off-hours contact is delivered by the
escalation path, which is what contract section 3 describes.

### Remaining before bot code enters `src/`

- [x] Answer every open decision in `for-agents/brd-teams-bot-escalation.md`,
      including decisions 5 and 6 added by this milestone. Resolved
      2026-08-24: contact directory and identity mapping both live in one
      repo config file (person directory + per-project escalation-level
      mapping); off-hours step surfaces the on-call contact only, no paging
      integration; escalation state persists in a GitHub Actions cache keyed
      per ticket. See `for-agents/brd-teams-bot-escalation.md` decisions 2-6.
- [x] Design and add the config file itself (schema for the person directory
      and the per-project/team L2-L5 mapping decided above). Added 2026-09-07 as
      `config/escalation.example.json`, validated by `src/escalation/escalation-config.ts`.
      `config/escalation.json` itself is deliberately absent: the loader fails
      visibly by path rather than shipping placeholder object ids that would
      misdirect messages.
- [x] Choose the recipient installation model. **Decided 2026-08-24:** a
      Teams app setup policy assigned to a known group, over
      `TeamsAppInstallation.ReadWriteSelfForUser.All` (broader standing
      permission, on-demand install not needed). Still needs an administrator
      to publish the app package to the organisation catalog and assign the
      policy to the recipient group; not yet executed.
- [x] Decide whether a GitHub OIDC federated credential replaces the client
      secret. **Decided 2026-08-24:** yes, matching the existing Vertex
      authentication pattern — no secret to store or rotate. Still needs the
      federated credential configured on the Entra app registration; not yet
      executed.
- [ ] Resolve an Entra object id for every intended recipient (every possible
      assignee plus L2-L5 contacts) to populate the new config file. Teams
      rejects email and user principal name for proactive direct messages.
- [x] Confirm the escalation clock reads the JSM resolution metric rather than
      elapsed time since the first-response breach. Implemented 2026-09-07:
      `src/escalation/escalation.ts` reads `resolutionSla.elapsedMinutes`, which is
      JSM's working-hours elapsed time.

### Delivery path revised 2026-09-08, from a working bot in the same tenant

`zero/goOrange` is a Teams Tab + Bot already published and running in this
tenant, and it solves proactive delivery differently. Its edge function
(`supabase/functions/teams-bot/index.ts`) does not call
`POST /v3/conversations` at all:

1. Graph finds the app in the catalog by `externalId`.
2. Graph reads `/users/{oid}/teamwork/installedApps`, and **installs the app for
   that person** if it is absent.
3. Graph reads `.../installedApps/{id}/chat` for the personal chat id.
4. The Bot Connector posts one activity into that chat.

This was adopted on 2026-09-08. It changes two things previously recorded here:

- **The Teams app setup policy is no longer needed.** The decision of 2026-08-24
  chose a setup policy over `TeamsAppInstallation.ReadWrite*` because the
  standing permission looked broader. But that permission is already granted and
  consented in this tenant for goOrange, so the narrower-looking option costs an
  admin request that the broader one does not. Publishing to the organisation
  catalog is still required — Graph finds the app by its catalog entry.
- **`403 ForbiddenOperationException` stops being the common failure.** It was
  the expected outcome for anyone who had not installed the app; installing
  first removes the condition instead of reporting it.

`https://smba.trafficmanager.net/teams` is confirmed as the Bot Connector
endpoint for this tenant, and the tenant id is
`376a710f-b223-451f-ba55-efc974d8716c`, both read from goOrange's configuration.

### The code decides when a reminder may arrive

GitHub's scheduler is not a clock — measured delays of 45 to 489 minutes, a
median near two hours, and on 2026-09-09 a run that never fired. No cron
expression fixes that.

Rather than move the clock outside GitHub, which would mean standing up a
scheduler the project does not otherwise need, the decision moves into the code.
`REMINDER_WINDOWS` names the hours a message may be delivered in, and the run
checks the local clock before sending. The cron only decides when to *try*.

That inverts the reliability problem:

- a late run inside the window still delivers;
- a run delayed into the night delivers nothing, rather than waking someone;
- the cron sits at the **start** of each window, so the usual two-hour delay
  still lands inside it — three hours of room in the morning, four in the
  afternoon;
- one cron per window means at most one run can deliver in each, so "once per
  window" needs no persisted state.

What it does not fix: a delay longer than the window's width misses that window
entirely. Against the 13 measured delays, 3 exceed the morning window's three
hours and the same 3 exceed the afternoon's four — so **roughly a quarter of
attempts miss**, and both attempts missing on the same day works out at about
one day in twenty. The cost of a miss is one skipped reminder about requests
already hours overdue, which is worth accepting rather than standing up
infrastructure for.

- [ ] Record a fortnight of run times and how many windows were missed. If the
      tail turns out worse than measured, the next step is an external trigger
      calling `workflow_dispatch`, which is immediate; the code-side window
      check stays useful either way.

### V2 milestone 2: verify the bot in production

- [ ] Publish the Teams app package to the organisation catalog. Build it with
      `npm run package:teams`.
  - Evidence 2026-11-07: catalog lookup succeeds in every delivering run, but
    the code falls back to a sideloaded entry and the log does not say which
    one was used. Teams admin to confirm in Teams admin center → Manage apps.
- [ ] Grant and consent the Graph application permissions:
      `TeamsAppInstallation.ReadWriteForUser.All`, `AppCatalog.Read.All`,
      `User.Read.All`.
  - Evidence 2026-11-07: catalog read and per-user installation are proven by
    22 delivering scheduled runs; `User.Read.All` is unproven. Entra admin to
    confirm, or drop it if `resolve:ids` is not used.
- [ ] Configure the GitHub OIDC federated credential on the Entra app
      registration (audience `api://AzureADTokenExchange`).
  - Evidence 2026-11-07: not configured in practice — `TEAMS_BOT_APP_PASSWORD`
    is set in every run, so the client-secret path is in use. Entra admin.
- [ ] Verify the private escalation directory contains all intended object ids.
      Never commit it; deliver it through `ESCALATION_DIRECTORY_JSON` as described
      in the evidence snapshot. Prior pilot configuration is recorded there.
  - Evidence 2026-11-07: every delivering run warns `1-2 breached request(s)
    have no participant in the escalation directory`. User to say whether those
    people are meant to be absent.
- [x] Run `npm run verify:bot -- <object-id>` and record the outcome here.
      Recorded 2026-09-08 in the evidence snapshot ("Live bot direct message
      from this codebase": `Direct message delivered`); 22 scheduled deliveries
      since. Not re-run on 2026-11-07 (it sends a message). [Report](plan/phase-4-bot-production/reports/2026-11-07-evidence.md).
- [x] Seed the escalation state before the first live run:
      `ESCALATION_SEED_ONLY=true` with `REMINDER_DRY_RUN` unset. A dry-run on
      2026-09-07 found 9 DC requests that have already crossed a level (L2:4,
      L3:3, L5:2); without seeding, the first live run delivers all of them,
      including two to the L5 contact.
      Done 2026-09-08 in the Actions cache: [34203911077](https://github.com/anarrraa/techsupport/actions/runs/34203911077)
      (`seed_only`, 7 crossed L2:2 L3:3 L5:2, 0 messages) preceded the first
      live GitHub delivery [34329397461](https://github.com/anarrraa/techsupport/actions/runs/34329397461).
      [Report](plan/phase-4-bot-production/reports/2026-11-07-evidence.md).
- [ ] Run `workflow_dispatch` with `dry_run=true` and confirm the direct-message
      counts look right and no identity appears in the log.
  - Evidence 2026-11-07: counts look right (dry runs skipped 2, 1, 5, 5; the
    following live dispatch delivered 5), but an identity **does** appear: the
    `env:` echo prints a staff email from `TEAMS_BOT_RECIPIENT_ALLOWLIST` in
    every run. Fix is a `.github/` change — user.
- [x] Run one controlled live delivery with the allowlist set to the two pilot
      recipients. Done 2026-09-08 from a local run: `Delivered 3 direct
      message(s) to 3 recipient(s)` covering 7 requests at L2, L3 and L5, with
      `withheld by allowlist: 0` — the directory holds only those two, so no
      other recipient was even planned.
- [x] Confirm no level is notified twice. The immediately following run reported
      `0 request(s) crossed an escalation level` and delivered nothing, against
      the state file the first run wrote.
- [x] Seed the **Actions cache** state before the first scheduled run. The state
      written above is local; the cache is separate and starts empty, so a
      scheduled run would re-deliver all 7 without `seed_only=true` first.
      Done 2026-09-08 by run `34203911077`; first scheduled run `34442164854`
      restored the chain. [Report](plan/phase-4-bot-production/reports/2026-11-07-evidence.md).
- [ ] Confirm the escalation state cache survives between scheduled runs and that
      no level is notified twice.
  - Evidence 2026-11-07: the cache half holds — 90 consecutive runs from
    `34204079955` to `42229509047` each restored the previous run's
    `escalation-state-<id>`, zero misses. The other half is by design not true
    yet: while the allowlist withholds a sibling leg (6-12 per run), the level is
    left unrecorded and the pilot recipient gets it again next in-window run
    (`src/escalation/direct-messages.ts:141`). Re-check after the allowlist is
    lifted (user).
- [ ] Confirm the Low L5 threshold question with the client.
  - Evidence 2026-11-07: open — client.

### V2 milestone 3: monthly dashboard backend

Requirements: `for-agents/prd-monthly-dashboard.md`. Approved 2026-10-19 by the user
ahead of the open MVP milestones 3 and 4, which stay open.

- [x] Prisma schema (`SLASnapshot`, `MonthlyReport`, `ChatMessage`) applies with
      `npx prisma db push` against a local Postgres. Done 2026-10-19 against
      `postgres:16-alpine` in Docker; all three tables created.
- [x] Reminder runs capture snapshots when `DATABASE_URL` is set, without
      changing reminder behavior. Done 2026-10-19 locally: synthetic dry runs
      through `runJiraTeamsReminder` wrote 4 rows, a repeated run instant added
      none, and an unreachable database logged one warning and exited 0.
      Unit tests cover the failure path.
- [x] `GET /api/reports/:month` returns aggregated metrics from snapshots.
      Done 2026-10-19 locally: `/api/reports/2026-10` returned 3 tickets from 4
      snapshots, `2026-13` returned 400, `/health` 200 (503 with database down).
- [x] Frontend dashboard reads `/api/reports/:month` through the Vite dev proxy
      (`VITE_USE_MOCKS=1` keeps the synthetic report). Done 2026-10-21 locally:
      `/dashboard` rendered 2026-10 counts (11 tickets, 4 first-response
      breaches) from synthetic `DEMO-*` snapshots, fetch 200, no console errors.
      Team, daily trend, prior month, and response times stay empty: the API
      does not provide them.
- [x] Restore database-backed reports and exports, preserving the frontend.
      Approved 2026-11-03. Removed hardcoded report/export data and random
      archive metrics; Prisma uses the generated client and PostgreSQL adapter.
      PostgreSQL 16 check on a disposable local database passed capture,
      duplicate suppression, health, and HTTP report reads with synthetic data.
      HTTP regressions cover exports, latest snapshots, invalid inputs, empty
      data, and sanitized 503 responses. Frontend typecheck, 6 tests, and build
      passed 2026-11-03; missing snapshot typing, a missing translation, and
      pre-existing unused imports were corrected. Postman requests against the
      local server passed 2 assertions (connected health and truthful empty
      report), exit 0. The installed CLI does not support `postman status`. Optional `DATABASE_URL` secret is wired
      into the local workflow file; not deployed or configured in GitHub.
- [ ] Capture verified against a real scheduled run's database (external).

## Internal reporting completion — 2026-11-04

User authorized a research agent followed by an implementation agent to complete
features, database integration, and dashboard layouts. The implementation scope
is the internal monthly snapshot experience in `for-agents/prd-monthly-dashboard.md`;
MVP external acceptance remains open. Existing product design and MN/EN apply.

- [x] Month selection, refresh, coverage metadata, and both SLA metrics.
- [x] Missing-metric disclosure and honest observed-data labels/exports.
- [x] Bounded monthly reads; visible errors instead of truncated reports.
- [x] Implement report/archive layouts with MN/EN, theme tokens, responsive
      structure, labeled controls, reduced-motion support, and export errors.
- [x] Query/HTTP/export/frontend regressions and disposable PostgreSQL evidence.
- [x] Browser visual, viewport, and keyboard acceptance. Executed 2026-11-06
      locally (headless Chromium, synthetic data, 4 pages × 3 viewports × mn/en ×
      light/dark): 48/48 without page h-scroll; fixed tabbable off-screen mobile
      drawer, Escape/focus for the drawer, sub-44px targets, and localized
      support upload errors (server detail kept as-is). Report:
      `plan/phase-6-reporting-acceptance/reports/2026-11-06-6.1-browser.md`.
- [ ] Production database provisioning/deployment and scheduled capture (external).

Executed evidence, 2026-11-04:

- Research agent inspected code and recommended the snapshot-only scope; builder
  implemented it; parent reviewed and corrected small contrast/adapter issues.
- Pinned Node 22.19.0/npm 10.9.3 toolchain verification passed. Root `npm test`
  passed 147, failed 0, skipped 1 opt-in DB test; typecheck and build exit 0.
- Frontend `npm test` passed 10, failed 0; typecheck and build exit 0 using the
  same pinned toolchain. Build retains a ~640 KB chunk-size advisory.
- `npm run db:push` applied the existing schema to disposable PostgreSQL 16.
  Opt-in database test passed capture, duplicate suppression, health, and HTTP
  reads under pinned Node 22.19.0. No schema expansion or real Jira rows used.
- Local Postman collection passed 6 requests / 6 assertions, exit 0, with cloud
  event reporting disabled. Contract/checks: `for-agents/monthly-report-api.md`.
- A real PostgreSQL month containing 100,001 synthetic rows returned 413 for
  report, PDF, and Excel; no partial result. Fixtures were deleted afterward.
- Ad hoc server rendering verified selected month, capture dates, missing-flag
  labels, and PDF/Excel controls in MN/EN. This is not browser visual evidence.
- Historical priority schemes stay in API/export totals; the mapped chart/table
  explicitly disclose their narrower contract-priority scope.

Remaining: production PostgreSQL and `DATABASE_URL`, release of the local
changes, scheduled capture evidence, Jira pause/calendar/goals, recipient-side
Teams rendering, four controlled scheduled runs, and Low L5 business decision.
No commits, pushes, secret changes, live messages, or production deployment were
performed in this change. Local test server/database were temporary.

## Client support report generator — authorized 2026-11-05

User explicitly prioritized this ahead of remaining MVP acceptance. Requirements:
`for-agents/prd-support-report.md`. Upload → per-group PDF; generated PDF bytes
are saved privately, while uploaded workbooks remain in memory only.

- [x] `buildSupportReport` (pure, TDD, synthetic fixtures): grouping, sections, period split, penalties, hours.
      Evidence 2026-11-05: `tests/support-report/support-report.test.ts` 12 pass; root `npm test` 159 pass / 0 fail / 1 skipped;
      typecheck and build exit 0. Not yet run against a real export.
- [x] Row reader for xlsx and csv (exceljs), required-column error.
      Evidence 2026-11-05: `tests/support-report/input.test.ts` 3 pass; root `npm test` 164 pass / 0 fail /
      1 skipped; typecheck and build exit 0. Local check on the real Sept DC export (not committed): open list,
      improvements and type counts match the signed "Бусад систем" PDF; the only gap is DC-944, which staff removed
      by hand. A typo'd `Resolved at` (DC-919) now fails visibly instead of counting as open.
- [x] PDF renderer: Cyrillic TTF, bar charts, signatures.
      Evidence 2026-11-05: `tests/support-report/pdf.test.ts` pass (valid PDF, embedded Noto Sans,
      deterministic bytes, no number-only pages); root `npm test` 166 pass / 0 fail / 1 skipped; typecheck and build
      exit 0. Local render of the real Sept DC export (not committed; DC-919 typo patched, DC-944 marked `Хасах`):
      totals 43, IT 33 / Change 10, 86% / 37 resolved, 6 open, defects 15 / 12 / 3 match the signed PDF.
      Visual check at 60 dpi only; no side-by-side review by support staff yet.
- [x] Upload endpoint (in-memory) + `ReportsPage` generate form; local gitignored client configs.
      Evidence 2026-11-06: `GET /api/support-reports/configs`, `POST /api/support-reports/period`,
      `POST /api/support-reports?config&from&to&group` in `src/backend/server.ts` (10 MB raw body, 20 000-row cap → 413,
      input errors → 400 with the reason, only the status is logged); configs in gitignored
      `config/support-report/<id>.json`, synthetic `example.json.sample` committed. After a separate review
      (CHANGES-REQUESTED, all blocking findings fixed: typed `SupportInputError`, server faults → 500 without details,
      `Object.hasOwn` config lookup, one download button per group, stale-period race): `tests/backend/server.test.ts`
      9 pass; root `npm test` 171 pass / 0 fail / 1 skipped; typecheck and build exit 0; frontend `npm test` 12 pass and
      `npm run build` exit 0. Local run with a synthetic CSV: curl and the `/reports` form (agent-browser) downloaded a
      valid PDF from each group button (Cyrillic renders), and a file missing columns shows "Missing required columns: …"
      on upload with the buttons disabled.
      Not yet run against a real client export through the UI.
- [ ] Confirm `Time to first response` export format with a real sample.
- [x] Pull the period from Jira as a prefilled workbook (user request 2026-12-03, replaces hand-editing filter 10996):
      `GET /api/support-reports/jira?config&from&to` → `.xlsx` with Jira columns filled and the manual columns empty;
      staff fill it and upload it through the existing form. A ticket resolved after the period now counts as open.
      Evidence 2026-12-03: [report](plan/phase-6-reporting-acceptance/reports/2026-12-03-support-jira-pull.md).
      Jira's `Time to first response` SLA averages 24–39 h for Sept defects vs 20 min in the signed PDFs, so it is
      not mapped; the staff's source for that figure is open.
      Review 2026-12-03: [changes requested](plan/phase-6-reporting-acceptance/reports/2026-12-03-support-report-review.md).
      Disposable PostgreSQL lifecycle passes; root 247/247 tests, frontend 25/25, both typecheck/build pass.
      The five review findings (period overwrite, stale replaced-PDF viewer,
      cross-origin writes, omitted categories and upstream authentication errors)
      were fixed in `188e934`; regressions pass in the 2026-12-04 project review.
      This review does not close staff sign-off or production acceptance.

## Live dashboard and project review — authorized 2026-12-04

The user requested a live monthly dashboard for DC, Shunkhlai and APU, per-person
views/charts, removal of the separate Reports screen, private reminder history,
table-based UI and directory JSON import. The later whole-project review request
authorized fixes and a push of the reviewed branch. Requirements and limits:
[live data contract](jira-stats-api.md), [dashboard PRD](prd-monthly-dashboard.md),
[history PRD](prd-reminder-message-history.md).

- [x] Implement and review the authorized UI/data changes, fix confirmed
      defects, and run local acceptance. Root 273 and frontend 28 tests pass;
      both typecheck/build, clean installs and zero-vulnerability audits pass.
      Disposable PostgreSQL and real loopback HTTP checks included.
      [Report](plan/phase-6-reporting-acceptance/reports/2026-12-04-project-review.md).
- [x] Push the reviewed branch and inspect remote validation. `0fbc9d9` is on
      `origin/feat/vercel-hosting`; [CI](https://github.com/anarrraa/techsupport/actions/runs/47254911510)
      and Vercel checks succeeded. [Evidence](plan/phase-6-reporting-acceptance/reports/2026-12-04-project-review.md).
- [ ] Browser/keyboard and staff acceptance of the revised UI and reports.
- [ ] Deployment acceptance and a real scheduled message-history write from
      the scheduled branch; existing production rollout gates remain open.

The local PDF configuration currently covers DC only. Shunkhlai/APU statistics
do not supply their PDF client configuration or contract terms; those must be
provided before claiming the same PDF flow is ready for all three.

## Restructure + documentation chat — authorized 2026-11-06

User asked for a feature-folder restructure (backend and frontend) and a RAG chat
over `documents/` (`for-agents/prd-docs-chat.md`). No DDD/Clean layers and no
monorepo tooling: the old `src/lib/` was already a framework-free core (split into feature folders by 2.1), and the repo is
already one git repo with two packages. Numbers match "End state and phases"
above; each item is its own commit and ends
with `npm test`, `npm run typecheck`, `npm run build` (and the frontend's
`npm test` / `npm run build` when it changes).

- [x] 0.1 gitignore `documents/` (client-confidential, public repo). Report: `plan/phase-0-clean-slate/reports/2026-11-06-0.1.md`.
- [x] 0.2 commit the current uncommitted work. Report: `plan/phase-0-clean-slate/reports/2026-11-06-0.2.md`.
- [x] 2.1 Backend feature folders. `src/shared/` (config, http, jira, teams-bot,
      teams-webhook), `src/reminder/`, `src/escalation/`, `src/monthly-report/`,
      `src/support-report/`; `agents/` and `workflows/` stay (Flue discovery);
      `backend/server.ts` keeps routes only. `tests/` mirrors it; update the
      `npm test` globs and every old `src/lib/...` path in `AGENTS.md` and `for-agents/`.
      Pure files stay framework-free; pdfkit/exceljs/express/Prisma only in
      `*-pdf`, `*-input`, `db`, `export`, `server`.
      Report: `plan/phase-2-restructure/reports/2026-11-06-2.1.md`.
- [x] 2.2 Frontend `features/` (monthly-report, support-report, reports-archive,
      chat, teams) + `shared/`; `components/ui/` stays (shadcn).
      Report: `plan/phase-2-restructure/reports/2026-11-06-2.2.md`.
- [x] 2.3 Replace the frontend's copied report types with `import type` from
      the backend's pure files; delete the copies.
      Report: `plan/phase-2-restructure/reports/2026-11-06-2.3.md`; phase: `plan/phase-2-restructure/REPORT.md`.
- [x] 3.1 Enable pgvector and add `DocChunk` to `prisma/schema.prisma`. DB change, needs user approval.
      Applied to a throwaway pgvector database only. Report: `plan/phase-3-docs-chat/reports/2026-11-06-3.1.md`.
- [x] 3.2 Pure Markdown chunker `src/docs-chat/chunk.ts` (TDD).
      Report: `plan/phase-3-docs-chat/reports/2026-11-06-3.2.md`.
- [x] 3.3 Vertex adapter (embed + generate, bounded) and `npm run docs:index`
      with content-hash skip.
      Report: `plan/phase-3-docs-chat/reports/2026-11-06-3.3.md`.
- [x] 3.4 `POST /api/chat` → embed question → top-k by cosine (optional
      client filter) → grounded answer + sources; tests with a fake adapter.
      Report: `plan/phase-3-docs-chat/reports/2026-11-06-3.4.md`.
- [x] 3.5 Wire `AdminChatPage` to the endpoint (replace the stub in
      `api-client.ts`), show sources and a client picker.
      Report: `plan/phase-3-docs-chat/reports/2026-11-06-3.5.md`.
- [x] 3.6 Live check — index the real `documents/` with the user's GCP
      project, ask known questions, record results here. Not done until executed.
      2026-11-06, user's GCP project (gcloud default), throwaway pgvector DB: 279 files → 2762 chunks
      (289 s), second run `new 0`; 6 of 7 questions correct with correct citations, one cross-lingual
      retrieval miss. Report: `plan/phase-3-docs-chat/reports/2026-11-06-3.6.md`; phase: `plan/phase-3-docs-chat/REPORT.md`.

## Hosting + auth (phase 5) — code items

Scope and reports: `plan/phase-5-hosting-auth/`. Requirements:
`prd-hosting-auth.md`. Code only; the phase closes after a real deploy.

- [x] 5.1 PRD `prd-hosting-auth.md` (auth code + PKCE, group check, signed
      session cookie, fail-closed startup, env, out of scope).
      Report: `plan/phase-5-hosting-auth/reports/2026-11-07-5.1.md`.
- [x] 5.2 Backend auth: login/callback/logout/me, session guard on `/api`,
      fail-closed startup; tests with a local signing key, no network.
      Report: `plan/phase-5-hosting-auth/reports/2026-11-07-5.2.md`.
- [x] 5.3 Frontend: 401 → `/api/auth/login`; signed-in name + sign-out in the header.
      Report: `plan/phase-5-hosting-auth/reports/2026-11-07-5.3.md`.
- [x] 5.4 Container: Dockerfile + `.dockerignore`, Express serves `frontend/dist`;
      `docker build`/`run` proof; README "Deploy (Cloud Run)" runbook (not executed).
      Report: `plan/phase-5-hosting-auth/reports/2026-11-07-5.4.md`.
- [x] 5.4a Team list replaces the Entra group: `SUPERADMIN_EMAIL` + `StaffMember`
      table, checked at login and on every request; Team page to add/remove.
      Report: `plan/phase-5-hosting-auth/reports/2026-11-09-5.4a.md`.
- [ ] 5.5 Deploy with the user's project, tenant and superadmin email; staff log in; a
      scheduled run's snapshot appears. Waits on the user.
  - 2026-11-17: host changed to Vercel + Neon (`prd-hosting-auth.md`). Code
    ready on `feat/vercel-hosting`: `api/index.ts`, `vercel.json`, Vertex over
    Workload Identity Federation, `SUPPORT_REPORT_CONFIGS`, 4 MB uploads.
    `vercel build` passes locally; the built function answers `/api/health`
    200, `/api/monthly-report` 401, login 302 to the tenant, and refuses to
    load without auth env.
  - 2026-11-17 deployed: https://techsupport-dashboard-zeta.vercel.app
    (`techsupport-dashboard.vercel.app` belongs to someone else). Neon free,
    `sin1`, schema pushed, 279 docs → 2762 chunks indexed. WIF pool `vercel`
    → `docs-chat-vercel` SA verified with a real embed call. Login reuses the
    `SLA Reminder Bot` app registration (no new app). `/api/health` 200,
    `/api/monthly-report` 401, login 302 to the tenant. GitHub secret
    `DATABASE_URL` set for scheduled capture. Open: system admin adds Web
    redirect URI `https://techsupport-dashboard-zeta.vercel.app/api/auth/callback`
    to that app; then a staff login and a captured snapshot close 5.5.

## Ticket digest line — decided 2026-11-16

PR #4 (`feat/ticket-digest`) proposed a model-written "where it stopped" line.
User chose the deterministic version: the model half sent summaries and client
comments to Gemini, which `AGENTS.md` forbids.

- [x] `↳` line under each reminder ticket from public comment authorship and
      time (no body, no model); dropped first when a message is tight. One
      recipient's failed delivery no longer fails the run; all failing still
      does. Dead `src/escalation/ticket-digest.ts` removed.
      Report: `plan/phase-1-mvp-acceptance/reports/2026-11-16-digest-line.md`.

## Teams message history — authorized 2026-11-17

Requirements: [prd-reminder-message-history.md](prd-reminder-message-history.md).
The user explicitly requested storing message contents to identify who received
which requests. This adds private delivery history, not an exactly-once ledger.

- [x] Store attempted channel/bot message chunks with recipient, exact text,
      included requests, attempt time and delivered/failed result; preserve
      dry-run privacy and isolate database failures from reminder delivery.
      Local implementation 2026-11-17; no production deployment.
      [Report](plan/phase-8-message-history/reports/2026-11-17-8.1.md).
- [x] Verify schema, storage and recipient lookup against disposable PostgreSQL
      and pass repository test/typecheck/build commands.
      Node 22.19.0 / npm 10.9.3: 226 tests passed, none failed/skipped,
      including both opt-in PostgreSQL checks; typecheck/build exit 0.
      [Report](plan/phase-8-message-history/reports/2026-11-17-8.2.md).
- [ ] Apply the additive schema to the configured database and observe a real
      scheduled delivery being stored (external; no live send authorized here).

## Reminder space configuration — authorized 2026-11-17

The user requested DC, Shunkhlai (SHT), and APU (APUT) spaces with independent
queries and people, and will supply their contracts for SLA matrix extraction.
Requirements: [prd-reminder-spaces.md](prd-reminder-spaces.md). Phase scope:
[phase-9-reminder-spaces](plan/phase-9-reminder-spaces/README.md).

- [x] 9.1 Private configuration drafts: three spaces, bounded validation,
      superadmin-only read/write API, revision conflicts, and MN/EN setup UI.
      Saving must not change the scheduled reminder or send Teams messages.
      Locally verified with disposable PostgreSQL; not deployed. Report:
      [9.1](plan/phase-9-reminder-spaces/reports/2026-11-17-9.1.md).
- [ ] 9.2 Extract and review the three supplied contracts in `sla-matrix.md`;
      record missing terms explicitly. Waiting for the user's contract files.
- [ ] 9.3 Validate live JQL/JSM metrics and supplied identities; integrate
      scheduled configuration reads, deduplicate scopes, seed new backlog and
      stage activation. Depends on 9.2; not authorized as a live send by 9.1.

The user's proposed named query catalog and detailed per-person SLA/comment
statistics are recorded in [proposal-jql-statistics.md](proposal-jql-statistics.md).
Collection, historical attribution, data retention and statistics access rules
still require a separate PRD before implementation.

## Post-MVP direction (historical scope boundary)

The Tech Success dashboard, Microsoft Entra group authorization, durable
notification ledger, personal Teams bot messages, read receipts, acknowledgements,
and analytics database are a separate V2. Do not add them to this MVP unless the
PRD and this roadmap are explicitly revised first.

## Agent context organization

On 2026-11-03, project requirements, SLA matrix, task list, setup/design
references, and this roadmap were consolidated in `for-agents/` at the user's
request. `AGENTS.md` remains the root entry point; `for-agents/README.md` indexes
the documents. This is a file organization change, not release acceptance.

## Roadmap update protocol

When an agent completes roadmap work, it must update this file in the same change:

1. Check only tasks supported by executed tests or external run evidence.
2. Add or replace evidence with the command result or GitHub run ID.
3. Keep unfinished or externally unverified tasks unchecked.
4. Add newly discovered release blockers to the earliest applicable milestone.
5. Do not broaden the MVP with post-MVP features while release blockers remain.
