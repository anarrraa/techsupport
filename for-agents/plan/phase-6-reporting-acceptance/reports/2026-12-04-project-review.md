# Whole-project review and fixes

Date: 2026-12-04 · Agent: codex · Implementation commit: `0fbc9d9`

## Asked

Review the whole project, make useful improvements, fix confirmed problems, and
push the reviewed work. Include the user's pending live dashboard, table-based
UI, private reminder history and directory-import changes on `feat/vercel-hosting`.

## Changed

- `src/shared/http.ts` — keep the timeout active through response-body reads,
  cap successful bodies at 10 MiB, cancel abandoned streams, and bound error
  diagnostics. A stalled 401 body cannot cause an authentication retry.
- `src/shared/jira.ts`, `src/reminder/sla.ts`, `src/reminder/reminder-message.ts`
  — retain completed JSM breach flags and elapsed time, keep absent flags null,
  and disclose missing overdue time without a timestamp-derived substitute.
- `src/reminder/reminder-intro.ts` — enforce the optional intro deadline even
  when a generator ignores cancellation; aggregate custom priorities as `Other`
  before model input and allow only fixed error names in public output.
- `src/escalation/`, `src/workflows/jira-teams-reminder.ts` — prevent private
  directory values/provider bodies from leaking through errors, reject
  conflicting Jira-to-Teams mappings, and use own-key checks for priority and
  directory lookups. Snapshot failures still leave reminder delivery independent.
- `src/monthly-report/jira-stats.ts`, `src/backend/server.ts` — validate project
  scope/dates and refresh input; use Ulaanbaatar months with the extra comparison
  month; distinguish ongoing/completed/missing SLA; share concurrent refreshes
  and cache successful results only. API responses prohibit browser caching and
  upstream failures return sanitized 502 rather than a staff-session 401.
- `frontend/src/features/monthly-report/` — apply project filters consistently,
  show measured/pending/missing coverage, retain current-backlog assignees,
  distinguish equal display names by account id, and surface refresh failures.
  Preserve the authorized charts and table-based redesign.
- `frontend/src/features/reminder-history/`, `src/reminder/message-history.ts`,
  `src/backend/db.ts` — expose bounded superadmin-only history, group by recipient
  identity, and flag missing/inconsistent chunks as incomplete.
- `frontend/src/features/spaces/` — merge missing identities and remap imported
  contacts without mutating the input; fail visibly on identity conflicts or
  capacity overflow. Bound local JSON imports to 128 KiB.
- `src/support-report/` — preserve explicit zero penalty overrides, safely count
  prototype-like category names, reject invalid dates, accept plain CSV minutes
  as input, and remove a compliance claim based only on an average. Preserve the
  existing Jira workbook → edited upload → saved PDF flow.
- `frontend/package.json`, both lockfiles, root overrides — remove six unused
  spreadsheet packages and update affected dependencies. React Router is now
  7.18.7; narrow overrides cover Effect 3.22.1, ws 8.23.0 and ExcelJS's UUID
  11.1.1 without replacing Flue or Prisma. Relevant upstream advisories:
  [React Router](https://github.com/advisories/GHSA-x8j4-g9rr-8j87),
  [Effect](https://github.com/Effect-TS/effect/security/advisories/GHSA-7589-6fvf-x4pw),
  [ws](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr),
  [UUID](https://github.com/uuidjs/uuid/security/advisories/GHSA-w5hq-g745-h8pq).
- `.github/workflows/ci.yml` — validate branch pushes and execute frontend tests.
  `.gitignore` excludes the private local history screenshot.
- `for-agents/jira-stats-api.md`, PRDs, roadmap and working references — record
  the user's scope changes, current contracts, attribution limits and evidence.

## Verified

Pinned Node 22.19.0 / npm 10.9.3; `verify-toolchain.mjs` exits 0.

| Check | Result | Evidence |
| --- | --- | --- |
| Clean installs | PASS | Root and frontend `npm ci` exit 0; Prisma client generated |
| Dependency audit | PASS | Root and frontend `npm audit --json`: 0 vulnerabilities |
| Backend tests | PASS | `TEST_DATABASE_URL=<disposable> npm test`: 273 passed, 0 failed, 0 skipped |
| Frontend tests | PASS | `npm test`: 28 passed, 0 failed, 0 skipped |
| Type checking | PASS | Root and frontend `npm run typecheck`: exit 0 |
| Production builds | PASS | Root and frontend `npm run build`: exit 0 |
| Request bounds | PASS | Real loopback HTTP sends headers and then stalls; body timeout stops it. Regression tests also cover body size and permanent-error retries |
| Persistence | PASS | Disposable pgvector/PostgreSQL 17: snapshot, history, space concurrency, and real HTTP PDF create/replace/reconnect/read/delete tests |
| Auth/privacy boundaries | PASS | Staff/admin/anonymous route regressions, same-origin writes, dry-run side effects and aggregate-only model/log tests pass |
| Review scope | PASS | Reminder/SLA/escalation, shared integrations, backend/auth/database, support PDFs, live/retained reports, documentation chat, frontend, configuration and CI inspected |
| External Jira metadata | PASS | Read-only `/rest/api/3/myself`: integration timezone is Asia/Ulaanbaatar; no ticket content recorded |
| Remote CI | PASS | [Run 47254911510](https://github.com/anarrraa/techsupport/actions/runs/47254911510) on `0fbc9d9`: clean installs, backend 269 passed / 4 opt-in DB skips, frontend 28 passed, typecheck/build passed |
| Vercel deployment check | PASS | GitHub's Vercel status on `0fbc9d9` is success; [deployment](https://vercel.com/anartuvshinjargalne-8937s-projects/techsupport-dashboard/2a9AxpDeGBgNon2PGbDUFrJzSd7T). No new authenticated production acceptance was run |
| Frontend bundle | WARN | Main JavaScript chunk is about 761 kB before gzip; Vite emits its existing size advisory |
| New UI / production acceptance | WARN | No new browser visual/keyboard pass, staff report sign-off, live Teams delivery or deployment acceptance was executed in this review |

Overall validation: **WARN**. Confirmed code findings above are fixed and the
required local/remote checks pass; external acceptance and the bundle advisory remain.
The five blocking findings from the 2026-12-03 support-report review were already
fixed in `188e934`; regression coverage remains passing.

## Not done / not verified

- No real Teams message, production database write, directory membership change,
  Jira configuration change, main-branch merge or manual deployment.
- This review does not close Jira pause/calendar/goal acceptance, recipient-side
  rendering, staff PDF sign-off, or the remaining rollout gates.
- The in-memory statistics cache is per warm instance; separate Vercel instances
  can pull Jira independently. A shared cache is an improvement if traffic grows.
- Current issue fields can change past statistics. Verified resolver history
  would require a separate changelog contract and implementation.
- Scheduled history stays empty until the history-writing workflow reaches the
  scheduled branch and executes. Dry runs cannot supply delivery evidence.
- The local support-PDF configuration covers DC only. Shunkhlai/APU need their
  own client groups, Jira mapping and contract terms before PDF readiness can be
  claimed; the three-project statistics endpoint does not configure PDFs.
- GitHub reports that the existing checkout/setup-node v4 actions use a deprecated
  action runtime. The job succeeded; upgrade their major versions separately.

## Next

The reviewed implementation was pushed and its remote CI and Vercel checks
passed. Complete a staff/browser acceptance pass and the existing production
rollout checklist next. The disposable review database was stopped after tests.
Route-level lazy loading is the next proportionate bundle-size improvement;
retained snapshot APIs remain available until removal is explicitly requested.
