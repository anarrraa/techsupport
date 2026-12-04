# Architecture

One Flue workflow, run by GitHub Actions twice a working day. Escalation routing
uses the cached state file; optional PostgreSQL stores SLA snapshots and private
Teams message history. The separate Express backend serves internal reporting
and documentation chat (see [data.md](data.md)).

## Run flow — `runJiraTeamsReminder` (`src/workflows/jira-teams-reminder.ts`)

```mermaid
flowchart TD
  A[fetchTickets: JQL search + JSM SLA per issue] --> B[selectReminderTickets: breached, unpaused, in calendar, in repeat window]
  B --> C{windowDecision: inside REMINDER_WINDOWS? or dry-run}
  C -- no --> Z[return counts, deliver nothing]
  C -- yes --> D[prepareBotDelivery: escalation candidates L2-L5]
  D --> F[channel post via webhook, if TEAMS_WEBHOOK_URL]
  D --> G[runBotDelivery: plan DMs, send, record state]
```

| Step | Where |
| --- | --- |
| Fetch tickets + both SLA metrics | `src/shared/jira.ts` |
| First-response selection | `src/reminder/sla.ts` |
| Delivery-window clock check | `src/shared/delivery-windows.ts`, called in the workflow |
| Empty scan warns and succeeds without sends | the workflow (user decision 2026-11-03) |
| Escalation candidates | `src/escalation/escalation.ts`, called in the workflow |
| Optional model intro (aggregate counts only) | `src/reminder/reminder-intro.ts` |
| Channel message build / post (incl. the `↳` digest line) | `src/reminder/reminder-message.ts`, `src/shared/teams-webhook.ts` |
| DM planning (recipients, allowlist, chunks) | `src/escalation/direct-messages.ts` |
| DM send (token, Graph install, Bot Connector) | `src/shared/teams-bot.ts` |
| Run journal (counts-only CI log) | `src/reminder/run-journal.ts` |
| Private attempted-message history (flushed even on failure) | workflow `finally` → `src/backend/db.ts` `captureMessageDeliveries` |

## Modules

| Path | Role |
| --- | --- |
| `src/shared/config.ts` | all env parsing and bounds; the only place `process.env` is read for a run |
| `src/shared/http.ts` | `fetchOk`: timeout includes the response body, 10 MiB success-body cap, bounded retry on 429/5xx, Retry-After capped at 60s |
| `src/shared/jira.ts` | Jira search + JSM SLA adapter; participant/comment author filtering |
| `src/reminder/sla.ts` | pure selection; `overdueMinutes` vs `elapsedSinceRaisedMinutes` |
| `src/escalation/escalation*.ts` | policy (pure), directory loader, state file |
| `src/escalation/direct-messages.ts` | pure per-recipient plan |
| `src/agents/*.ts` | thin Flue `defineAgent` bindings; prompt text lives in the feature folder |
| `src/monthly-report/jira-stats.ts` | bounded live DC/SHT/APUT statistics; JSM cycle state and completed elapsed time only |
| `frontend/src/features/<name>/` | one folder per screen: monthly-report (Dashboard), support-report, reminder-history, chat, teams, spaces |
| `frontend/src/shared/` | code used by 2+ features: `utils/` (api-client, report-requests, spaces-requests, format), `i18n.tsx` (`t(key, vars)` fills `{name}`), `components/layout`; `components/ui/` + `lib/utils.ts` stay (shadcn aliases). Backend types: `import type` via `@backend/*` (`frontend/tsconfig.json` paths → `../src/*`) |
| `scripts/` | local tools: trace, verify bot, resolve Entra ids, package Teams app, toolchain check |
| `packages/teams-app/` | Teams app manifest + icons (`npm run package:teams`) |
| `config/escalation.example.json` | directory shape; real `config/escalation.json` is gitignored |

Two transports, independent: webhook alone or bot alone is a valid deployment
(`src/shared/config.ts`). Bot config is null when `TEAMS_BOT_APP_ID` and
`TEAMS_BOT_TENANT_ID` are both unset (`config.ts`).

Dependency seam for tests: `WorkflowDependencies` (`workflow :72-101`) — tests pass
fakes through `options.dependencies`.

The dashboard uses `/api/jira-stats`, not snapshot exports. Each warm Express
instance caches one successful pull for ten minutes and shares an in-flight
refresh; failed refreshes clear the cache. The UI shows twelve Ulaanbaatar months
with an extra comparison month fetched. Private history reads are superadmin-only
and capped at 2,000 chunks. All `/api` responses prohibit browser/shared caching.
See [jira-stats-api.md](jira-stats-api.md) for data and attribution limits.
