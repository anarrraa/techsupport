# Support report: pull the period from Jira

Date: 2026-12-03 · Agent: claude · Commit: uncommitted

## Asked
Staff edit the dates of Jira filter 10996 every month, export, add the manual columns and build the PDF by hand.
The user asked to automate the Jira part; the manual columns stay human-filled in Excel and uploaded.

## Changed
- `src/support-report/jira-rows.ts` — period JQL, Jira issue → upload-shaped row, manual columns empty, own 5 000-row bound.
- `src/support-report/input.ts` — `writeRows`, the xlsx inverse of `readRows`.
- `src/support-report/support-report.ts` — `jira` config section; `Resolved at` after the period counts as open.
- `src/shared/jira.ts`, `src/shared/config.ts` — `fetchIssuePages` takes fields and is exported; `loadJiraConfig` split out.
- `src/backend/server.ts` — `GET /api/support-reports/jira`; configs list a `jira` flag; shared query validation.
- `frontend/src/features/support-report/SupportReportForm.tsx`, `report-requests.ts`, `api-client.ts`, `i18n.tsx` — "Jira-аас татах" button.
- Tests added to `tests/support-report/support-report.test.ts` and `tests/backend/server.test.ts`.
- Follow-up, same day: `src/support-report/pdf.ts` gets the samples' look: logo, header table, KPI strip, donut,
  column and trend charts. A ticket resolved after the period shows "Дараа хаагдсан". `SupportReportForm` shows the PDF
  in an iframe instead of downloading it. `vercel.json` ships all of `assets/`, not only the fonts.
- Second follow-up: PDFs are saved (`SupportReportFile` in `prisma/schema.prisma`, `supportFiles` in `src/backend/db.ts`,
  `GET/DELETE /api/support-reports/files[/:id]`). New page `frontend/src/features/support-report/SupportReportsPage.tsx`
  at `/support-reports` with a 3-step generator, folder tree and viewer.

## Verified
- `npm test` → 243 pass / 0 fail / 3 skipped; `npm run typecheck` → exit 0; `npm run build` → exit 0
- frontend `npm run typecheck` → exit 0; `npm test` → 25 pass / 0 fail; `npm run build` → exit 0
- Live Jira, Sept 2026 DC, local gitignored config: 123 rows pulled (94 created in Sept + carried over), xlsx round-trips
  through `readRows`. GP 50 tickets / 33 resolved by month end; Бусад 44 / 34. The signed PDFs say 51 / 37 and 43 / 37:
  System was edited on a few tickets afterwards, and the PDFs counted tickets resolved after Sept 30 (signed Oct 5).
- Local backend + curl: `GET /api/support-reports/jira?config=dc&from=2026-11&to=2026-11` → 200, valid xlsx.
- Browser (local, agent-browser): pull September → upload → "GP систем" opens a 6-page PDF in the page viewer.
- Local Postgres (docker `pgvector/pgvector:pg17`, `prisma db push`): both groups saved, listed under
  Дижитал концепт ХХК → 2026 оны 9-р сар, still there after reload. Phone width (390 px) checked.
- `npm test` → 244 pass / 0 fail / 3 skipped (new files-folder case in `tests/backend/server.test.ts`).

## Not done / not verified
- Not deployed. The Neon database needs `prisma db push` for `SupportReportFile` first. Vercel needs `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` and a
  `jira` section in `SUPPORT_REPORT_CONFIGS`.
- First response: Jira's SLA field disagrees with the signed PDFs by two orders of magnitude, so it is not mapped.

## Next
Staff side-by-side review of one month made with the pulled workbook.
