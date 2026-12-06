@../AGENTS.md

## Working with the user

- **No questions during work**: Don't ask via AskUserQuestion. Write decisions/notes to this file instead.
- **Write decisions here**: If a choice needs to be made, save it to for-agents/claude-notes.md (this file) so it's in context.
- **Parallel workers preferred**: Use orchestration (orch spawn) for multi-part tasks.
- **Tech stack choices**:
  - PDF export: PDFKit (lightweight, no browser needed - Puppeteer was too slow)
  - Excel export: exceljs (lightweight, for data export)
  - Dashboard: React + shadcn/ui with Recharts for charts
- **Reports format**: Match the samples provided (Excel + PDF with metrics, priority breakdown, charts)

## Phase 3 Implementation: PDF/Excel Exports + ReportsPage + Spreadsheet View

**Status**: COMPLETE ✓

**Backend (export.ts)**:
- `generatePDF(report)`: Creates PDF with summary metrics, priority breakdown, timestamp
- `generateExcel(report)`: Creates Excel workbook with 2 sheets (Summary + Priority Breakdown)
- Routes: `/api/reports/:month/export?format=pdf|excel` with proper Content-Type + filename headers

**Frontend (ReportsPage.tsx)**:
- ReportsPage component: Shows archive of last 12 months
- Download buttons: PDF and Excel for each month
- api-client functions: `downloadPDF()` and `downloadExcel()` handle file download

**Frontend (DashboardPage + ReportSpreadsheet)**:
- ReportSpreadsheet: Table-based view of report data on dashboard
- Shows summary metrics and priority breakdown
- Clean Tailwind styling with hover effects
- View-only table (foundation for future interactive spreadsheet editor)

**Verified**:
- PDF exports: Valid PDF files generated (1.8KB sample)
- Excel exports: Valid XLSX files generated (7.5KB sample)
- Spreadsheet display: Report data renders as table on dashboard
- All 141 tests pass
- Typecheck: All TS types correct

## Support report generator (xlsx/csv → per-system PDF) — decisions (2026-11-05)

- Goal: input a Jira export like `9 сарын тайлан DC.xlsx` (or CSV), output PDFs like the Shunkhlai / "Бусад систем" support reports.
- Step 1 (C): stateless — file in, PDF out. No database.
- Step 2 (A, later): persist raw rows schemaless in Postgres `jsonb` via existing Prisma (not MongoDB — no second DB).
- Columns are read by header name; unknown columns ignored; missing required columns
  (`Issue key`, `Summary`, `System`, `Priority`, `Request Type`, `Status`, `Created`, `Resolved at`) fail visibly.
- Report grouping: one local config per client (gitignored), listing report groups → systems (`*rest` = remaining),
  plus header fields (client, scope, contract №, signer/receiver). Signer phone numbers stay out of git.
- Penalty (алданги): overdue days from input column `Хэтэрсэн хоног` (never computed from timestamps — Jira owns SLA);
  daily rate per system (+ contract №) from config; `Нийт = days × rate`; a filled `Нийт` input cell overrides (negotiated amounts).
- Repeated defects: optional input column `Давтан` = human-written group label. Column present but empty → "Давтан гарсан доголдол байхгүй";
  column absent → "тэмдэглэгээ хийгдээгүй" (never falsely claim none). No LLM / fuzzy grouping (Jira content must not reach an LLM).
- Sections: one fixed template (union of both samples), each section filtered by `Request Type`; empty section → one line
  "... бүртгэгдээгүй". Per-client config maps that client's Request Type names → sections, optional `"hide": [...]`.
- Shape: `readRows(file)` (exceljs reads xlsx + csv) → `buildSupportReport(rows, config, period)` in `src/support-report/support-report.ts`
  (pure, TDD surface, synthetic fixtures only — repo is public) → `renderSupportReportPdf(report)` in `src/support-report/pdf.ts`. CLI entry via npm script.
- PDF needs an embedded Cyrillic TTF (Helvetica has no Cyrillic). Charts: hand-drawn PDFKit bar charts only (pies become bars), no chart lib.
- No CLI. Dashboard `ReportsPage` gets a "generate report" upload: drop file, pick client config, download one PDF per group.
  Upload endpoint parses in memory and stores nothing. Period auto-suggested from the file (latest `Created` month), editable
  (quarters). Rows created before the period and still open at its start → "өмнөх үеийн хаагдаагүй" section; rows after → skipped.
- First response average: optional Jira SLA column (`Time to first response`, Jira-computed) → average over defects vs config target.
  Column absent → line omitted. Never derived from timestamps/comments. TODO: confirm the CSV export format of that column with a real sample.
- Hours: manual columns `Хүн цаг` (total) and `Дараах төлбөрт цаг`. Improvement section shows the difference, paid-work section shows
  `Дараах төлбөрт цаг`. Optional config `improvementHoursPerMonth` only adds a "X of N quota hours used" line; no auto-allocation.
- Free text: per-ticket `Тайлбар` column shown in open/penalty tables; section prose is template-generated. Output PDF only
  (regenerate from the edited Excel). Section-level free notes (upload form) deferred.
- Upload wiring (2026-11-06): done inline, not via `orch` workers — the support-report base files were uncommitted, so
  worktrees from `main` would not contain them, and committing was not allowed. `/period` also runs
  `buildSupportReport`'s input checks (zero groups) so a bad file fails at upload instead of silently leaving the
  period empty. Unknown (well-formed) config id → 404; malformed → 400.
  Review fixes (same day): input checks are `assertSupportRows` + `SupportInputError` in `support-report.ts`
  (only that class and read errors → 400; anything else → 500 "Internal error"). The form has one button per group
  (each download is its own click, so the browser doesn't block it) instead of one button looping over groups.
  Not done: validating query params before the 10 MB body is buffered (bounded, nit).

## Restructure + docs chat — decisions (2026-11-06)

- Feature folders, not DDD/Clean/monorepo tooling. Phases and status: `roadmap.md` → "Restructure + documentation chat".
- Docs chat corpus = `documents/**/*.md` (279 client system docs, ~3.8 MB). Gitignored — repo is public.
- Sending those docs to Vertex AI in the user's own GCP project is accepted by the user's request; Jira data never goes there.
- Gates still open: committing current work (Phase 0b) and enabling pgvector on the DB (Phase 4a) need explicit user OK.

## Browser acceptance (6.1) — decisions (2026-11-06)

- Closed mobile drawer uses `invisible` (keeps links out of Tab order) instead of `inert` (React 18 has no typed `inert` prop and
  `lg` must stay interactive). Slide-out animation is lost on close; slide-in stays.
- Support upload 4xx: frontend shows a localized lead (`support.invalid`) + the server detail unchanged (column names stay as in the export). 6.1 checked.

## Team list login + level reminder wording — decisions (2026-11-09)

- Web app sign-in: in-app team list (`StaffMember`) + `SUPERADMIN_EMAIL` instead of an Entra group. Superadmin = env var, not a row,
  cannot be removed. Member emails only in the DB (repo is public): the superadmin adds the team on the Team page after first login.
- Email = lowercased `preferred_username`; safe because the issuer pins our tenant. Membership re-checked per request (one indexed lookup).
- Escalation DM header: "🚨 <n>-р түвшний сануулга" (user found "Эскалаци — L2" odd). Teams manifest text left as is (needs re-upload).

## Hosting moved to Vercel — decisions (2026-11-17)

- User asked to host the admin dashboard on Vercel and keep the docs chat. Replaces Cloud Run + Cloud SQL in `prd-hosting-auth.md`.
- One Vercel function `api/index.ts` exports the Express app; `vercel.json` rewrites `/api/*` to it and serves `frontend/dist`.
  `assertExposure('0.0.0.0', …)` there means a deploy without Entra env fails instead of serving an open API.
- DB: Neon (Vercel Marketplace), pgvector. Vertex: Vercel OIDC → GCP Workload Identity Federation → service account
  (`src/docs-chat/vertex.ts`), only when `VERCEL` is set; local and GitHub Actions keep ADC.
- Support report client configs (signer phones, not in git) come from `SUPPORT_REPORT_CONFIGS` JSON on Vercel; files locally.
- Upload cap 10 MB → 4 MB (Vercel body limit 4.5 MB).
- `Dockerfile`/`.dockerignore` are now unused; deleting them waits for the user's OK.
- Deployed 2026-11-17 to the user's personal Vercel scope (hobby): https://techsupport-dashboard-zeta.vercel.app.
  Login reuses the `SLA Reminder Bot` Entra app (client id/secret = bot's); the system admin owns it and must add the
  Web redirect URI. The user has no Entra/Teams admin rights.
- The user's global npm has `legacy-peer-deps=true`, which strips peer deps from `package-lock.json` and breaks
  `npm ci` on Vercel. Install with `--legacy-peer-deps=false` in this repo.

## Support report from Jira — decisions (2026-12-03)

- Today staff edit the dates in Jira filter 10996 "DC Monthly" (`project = DC AND created >= … AND created <= …`), export
  to Excel, add the manual columns by hand, then build the PDF by hand.
- The manual columns (`Хэтэрсэн хоног`, `Дараах төлбөрт цаг`, `Давтан`, `Тайлбар`, `Хасах`, `Нийт`) stay out of Jira:
  staff fill them in Excel and upload. No Jira custom fields, no DB overrides.
- New step: the dashboard pulls the period from Jira (base JQL per client config + period dates) and returns a
  prefilled `.xlsx` with the same headers the upload reads, manual columns empty. The existing upload → PDF flow is unchanged.
- Jira field ids (zerotech, checked on DC-931): System `customfield_10210`, Request Type `customfield_10010.requestType.name`,
  Organizations `customfield_10002`, Хүн цаг = Labor Hours `customfield_10796`, Department `customfield_10240`,
  Time to first response `customfield_10072` (completed cycle `elapsedTime.millis`).
- Re-pulling September 2026 gave 94 tickets (PDFs: 51 + 43 = 94), but the System field on a few tickets changed after
  the report, and 90 are resolved now vs 74 in the report. `isResolved` only checks that `Resolved at` is a date, so
  "resolved" must become `Resolved at` ≤ period end for a late pull to show the month-end state.
- PDF look (user: "iim goy mash olon chart"): matches the signed samples. ZEROTECH logo on every page
  (`assets/zerotech-logo.png`, cut from the sample PDF), bordered header table, KPI strip, two chart panels per row
  (bars, donuts, system columns, daily trend). This replaces the earlier "bars only" ponytail.
- A ticket resolved after the period shows the status "Дараа хаагдсан" with its real date in the resolved column.
  Jira only gives today's Status, so the earlier version printed "Resolved" in the open list.
- The PDF opens in an iframe (the browser's own viewer), with a separate download button. No PDF viewer library.
- PDFs are stored (user: "pdf ee hadgalachdag folder"): Prisma `SupportReportFile` (bytes in Postgres, ~40 KB each),
  unique per config + group + period, so regenerating from an edited workbook replaces the file. The uploaded
  workbook is still not stored. New page `/support-reports`: 3-step generator on top, then a client → period folder
  tree with delete, and the viewer. The old form left the Reports page. The table needs `prisma db push` on Neon
  before deploy (not done; asks first).
- Review fixes (same day, report `2026-12-03-support-report-review.md`): with auth on, every non-GET `/api` request must
  carry `Origin` = `PUBLIC_URL` (one guard in the session middleware, replacing the spaces-only one). A Jira
  `ExternalRequestError` is a 502, never a 401 that would send staff to Entra login. Chosen months survive an upload.
  `savedAt` versions the viewer URL. Charts merge overflow rows into "+N бусад".

## UI audit fixes — decisions (2026-12-06)

- Pages are `React.lazy` chunks (main JS 761 kB → 294 kB; Recharts only in the dashboard chunk). `vite:preloadError`
  reloads the tab, so a tab open across a deploy fetches the new chunk hashes instead of going blank.
- Dashboard slices are computed once per data/project/month (`slice()` in `DashboardPage.tsx`). 8 KPI tiles (added
  resolution SLA breached) so 2/4/8 columns have no hole. Empty charts say so; charts carry `role="img"` labels.
  The current month is still compared with the full previous month (month-to-date vs whole month); not changed.
- One i18n: `space-copy.ts` merged into `i18n.tsx` as `space.*`. Project names are `project.*` keys (SHT reads
  "Shunkhlai" in English). Shared bits live in `shared/components/controls.tsx` (`Panel`, `Segmented`,
  `useParamState`, `Empty`, `Failed`). Ulaanbaatar date helpers live only in `shared/utils/format.ts`.
- Status tokens (`--healthy/--warning/--breached`) are darker in light mode and lighter in dark mode, for 4.5:1 small text.
- Docs chat thread is a module store mirrored to sessionStorage: survives navigation and reload, gone when the tab
  closes. Failed answers carry a retry with the original client; `[n]` citations link to their source line.
- Reminder history is hidden from non-admins in the sidebar. Support PDF delete uses an inline confirm, not
  `window.confirm`. Uploads over 4 MB fail in the browser before uploading.
- Deleted: `api-client.ts`, `types/dashboard.ts`, `useChatQuery.ts`, `card.tsx`, `space-copy.ts`, `formatDuration`.

## Frontend redesign — decisions (2026-12-04)

- User: "recreate the front-end ... in dashboard section and delete the reports section, all I need is support-reports",
  designs for every page first (HTML prototype rendered in the thread), then build.
- `/reports` (12-month archive) is gone, and so are the SLA-Report PDF/Excel buttons. The backend
  `/api/reports/:month/export` route and `src/monthly-report/export.ts` stay until the user OKs deleting them.
- Dashboard: verdict sentence first (tickets, first-response met %, change vs the month before), one KPI strip with
  deltas, two small charts on one 12-month axis (tickets bars, met % line; a click opens that month), the latest 5
  saved support PDFs, the priority table, and the coverage text as a footnote. The 12 months are 12 cached
  `['report', month]` queries, no new API.
- Support reports: step circles turn into checks (period valid, Jira pulled for this config+period, file read), the
  open PDF is `?file=<id>` so the dashboard links straight to it, delete moved to the viewer toolbar.
- Sidebar: Dashboard, Support reports, Docs assistant, then "Settings" (Team, Reminder spaces); the signed-in user and
  sign-out sit at its foot. Header keeps title, language, theme and the auth alert.
- Removed dead code with it: frontend `toMonthlyReport` (the server already shapes the response), `MetricCard`,
  `PriorityChart`, `PriorityBreakdownCard`, `ReportSpreadsheet`, `CoverageNotice`, `QueryState`, `StatusDot`,
  `PriorityBadge`, `colors.ts`, unused shadcn `dialog/progress/table/tabs`, the priority CSS tokens.
- Reminder spaces get "JSON-оос нэмэх": the admin picks `config/escalation.json` in the browser, `mergeDirectory`
  (frontend `features/spaces/space-directory.ts`) adds people not already in the draft and fills empty L2–L5/on-call
  from `projects[<space>]`/`onCall`. Nothing is saved until the admin presses Save. The server never reads the file
  (Vercel has no copy; GitHub Actions gets it from the `ESCALATION_DIRECTORY_JSON` secret).
- Reminder history page `/reminders` (user: "hun bolgon ruu hezee ymar sanuulga ywsan"): admin only, like the
  directory. Details in `prd-reminder-message-history.md`. The scheduled workflow runs from `main`, which has no
  message-history writer yet, so the page stays empty on prod until `feat/vercel-hosting` is merged.
- All UI lists are tables (user: "ui uudiig iluu table based"), one shadcn `Table` restored for them.
- Dashboard now pulls Jira live (user: DC, Shunkhlai, APU, every statistic month by month, who resolves, average hours,
  at least 10 views, per person): `GET /api/jira-stats` → `src/monthly-report/jira-stats.ts` pulls DC/SHT/APUT tickets
  created or resolved in the last 12 months or still open (~1,200 rows, ~17 s), no summary/comment text, cached 10 min
  in memory; `fresh=1` from the Refresh button. All slicing is in the browser (`features/monthly-report/stats.ts`).
  Views (user then asked for "graphic pie chart" everywhere): KPI strip, created/resolved per month, avg hours per
  system, donuts for system share / who resolved / request type / priority / open-by-status, SLA met per system bars,
  module bars, day by day, resolved per person, person × month heatmap. The per-system and per-person tables stay as
  tables: they hold 8–9 numbers per row. Donuts keep 7 slices and merge the rest into "Бусад".
- "Hours to close" uses only Jira's own Time to resolution SLA (customfield_10071, completed cycle working time), per
  the "no SLA/calendar math from timestamps" invariant. Only ~260 of ~1,200 tickets carry it, and SHT/APUT none, so
  their hours show "—". Calendar created→resolved hours would cover all tickets but need the user's OK to relax the
  invariant. The snapshot dashboard (`/api/reports/:month`, `aggregateMonth`, `export.ts`) is no longer used by the UI;
  deleting it waits for the user.
- Dashboard person views (2026-12-06). User: Request participants are the people who helped close a ticket, and
  uyanga, Delgertsetseg, Unursaikhan.G are service desk admins who sit on most tickets, shown apart and faded.
  A ticket counts in full for every staff participant (146 of 148 tickets resolved since 2026-11-01 have one; admins
  appear in only 8 of those slots, while they wrote most last comments). Fallback: last staff commenter, then
  assignee. Admin ids live in `JIRA_SERVICE_DESK_ADMINS` (repo is public); Vercel needs the same variable.
  Labor hours count in full for each participant, so per-person hours don't sum to the total.
  User then: "binderya nasanochir geh humuusiig has" → `JIRA_STATS_EXCLUDED` ids are skipped at every step
  (participant, commenter, assignee), so the ticket falls to the next person.
- Deployed 2026-12-06 17:07 (user: "prodoor sayniihiig deploy"): commit `5a85dc2`, Vercel env `JIRA_SERVICE_DESK_ADMINS`
  and `JIRA_STATS_EXCLUDED` added to Production (piped from `.env`), `vercel deploy --prod` → `techsupport-dashboard-puf0h0oo0`,
  Ready, aliased to https://techsupport-dashboard-zeta.vercel.app. `/api/health` 200, `/api/jira-stats` 401 without
  login, new 295 kB main chunk served. Signed-in dashboard not checked (needs the user's Entra login).
