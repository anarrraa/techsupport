# PRD: Stored Teams reminder messages

Authorized by the user on 2026-11-17: store the reminder message contents in the
database so staff can answer who was sent which requests. This authorizes the
specific persistence below; it does not authorize sending a new message,
deployment, a read-receipt feature, or using Jira data in a model.

## Behavior

- With `DATABASE_URL`, record each attempted Teams message chunk after the
  transport returns success or failure. Store the exact rendered message text,
  transport, directory recipient name and Entra object ID (bot only), included
  ticket keys, reminder/escalation kind and level, chunk index/count, attempt
  timestamp, a per-workflow run ID, and delivered/failed status. Failures retain
  only a fixed reason code, never exception text or credentials.
- A successful send means the transport accepted the message, not that the
  person read it. No record may be described as delivered before send succeeds.
- Failed chunks are separate from successful chunks; later unattempted chunks
  are not recorded as sent. Partial delivery and existing escalation-state
  behavior remain unchanged.
- Persist accumulated results even when a later send or state write fails.
  Database persistence is additive and best effort: a failure warns using a
  fixed aggregate-only message and must not change delivery or exit status.
- Dry-run, seed-only, empty scans, gated recipients and out-of-window runs write
  no message-history records. Existing SLA snapshots retain their own behavior.
- Database writes use explicit batch and total-row limits and the existing
  connection/query timeouts. No history is silently truncated.

## Privacy and boundaries

`ReminderDelivery` is a separate private table. This is an explicit exception to
the earlier metadata-only reporting scope for message history; `SLASnapshot` and
the existing unused `ChatMessage` table retain their existing contracts.
Message text and identities never enter public CI logs, workflow output, model
input, shared agent documentation, fixtures or the docs-chat retrieval corpus.
No webhook URL, token, email directory dump, or raw provider error is stored.
Only the already rendered outbound message text is retained, not raw Jira
comment bodies. Access remains through the private database; no new public API
or UI is added in this item. Retention follows database operations policy; an
automatic purge policy is not introduced without a retention decision.

This is delivery history, not an exactly-once ledger or source of Jira SLA
state. Persistence can fail after Teams accepts a message. Historical sends
before this feature cannot be reconstructed reliably or backfilled as facts.

## History page (2026-12-04)

The user asked for a UI showing when each person got which reminder. `GET /api/reminder-deliveries?days=1-90`
(superadmin only, `no-store`, newest 2,000 chunks plus a `truncated` flag) feeds the `/reminders` page: recipients
on the left with counts and failures, messages by Ulaanbaatar day on the right, chunks of one run, recipient, kind
and level merged into one message. It reads only; it sends nothing and is not a read receipt. Rows exist only once
the scheduled workflow runs code that stores them (main does not yet).

## Acceptance

Workflow tests cover exact bodies/recipients/ticket associations, channel and
bot chunks, mixed success/failure, persistence on thrown sends, database failure
isolation, and no writes on dry-run or seed-only. A disposable PostgreSQL check
proves storage and lookup by recipient. Required repository test, typecheck and
build commands pass. Production migration and the first scheduled stored
delivery remain separate external acceptance checks.
