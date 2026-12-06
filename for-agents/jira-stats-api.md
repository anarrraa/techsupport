# Live support statistics API

Authorized by the user's 2026-12-04 request for monthly DC, SHT and APUT statistics,
per-person breakdowns and charts. This supersedes the snapshot-only dashboard UI;
the existing snapshot read/export endpoints remain supported separately.

## Contract

- `GET /api/jira-stats[?fresh=1]` requires a current staff session. Every response,
  including errors, is `Cache-Control: private, no-store`. Other `fresh` values
  return 400. Default reads reuse a ten-minute cache; concurrent normal/forced
  refreshes share one in-flight pull. A failed pull clears the cache and returns
  sanitized 502, never a staff-login 401 or stale/synthetic results.
- Response: `{ fetchedAt, rows }`. `fetchedAt` records successful pull completion.
  Rows contain issue key, project, created/resolution dates, current status/open
  flag, priority, request type, system, `people` (`{ id, name, admin }[]`),
  labor hours, both Jira breach flags and cycle states, and completed resolution
  SLA elapsed minutes. `people` (user request 2026-12-06) = the staff (`atlassian`)
  Request participants; with none, the last staff comment author; then the current
  assignee. `admin` marks ids in `JIRA_SERVICE_DESK_ADMINS`; ids in
  `JIRA_STATS_EXCLUDED` are skipped at every step. The `comment` field
  is requested only for author ids; Jira search returns the newest 20 comments, so
  the latest is included. No summary, description or comment text is returned,
  and nothing from this endpoint is sent to a model.
- Only DC/SHT/APUT are queried. Include the previous twelve Ulaanbaatar calendar
  months plus this month (the extra month supports the first visible month's
  comparison), and unresolved carryover. The integration account's Jira timezone
  must be Asia/Ulaanbaatar for date-literal JQL boundaries. A maximum of 10,000
  rows / 100 pages applies; truncation, invalid dates or out-of-scope results fail
  visibly instead of producing partial statistics.
- Calendar months/days are Asia/Ulaanbaatar. These are operational counts from
  current issue fields, not frozen historical contractual compliance. Reopened
  or reassigned issues can change a past month's figures. The developer is
  attribution, not proof of who resolved an issue.
- SLA-met rates count completed cycles with known Jira flags only. Show measured,
  pending and missing sample counts; an ongoing unbreached cycle is not a success.
  Resolution hours use completed JSM elapsed time only. Missing duration is null;
  do not derive SLA time from created/resolved timestamps.
- People group by Jira account id; equal display names do not merge. Include
  developers with current backlog even if they created/resolved nothing that month.
  Project selection scopes all views consistently.

## Private reminder history

`GET /api/reminder-deliveries?days=1..90` remains superadmin-only, defaults to 30
days, returns at most 2,000 stored chunks plus `truncated`. Missing chunks at a
read boundary or unattempted chunks after failure must be visibly incomplete,
never labelled a complete delivered message. Filter/group recipients by Entra
object id, with the directory name for display. This read sends nothing and does
not prove a person read a message.

## Verification

Synthetic regression tests under `tests/backend/`, `tests/monthly-report/` and
`frontend/tests/features/` cover the contract. Real loopback HTTP and disposable
PostgreSQL checks must be reported separately from external production evidence.
