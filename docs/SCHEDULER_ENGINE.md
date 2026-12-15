# Scheduler engine

Schedules are persisted in PostgreSQL and materialized in BullMQ's job-scheduler registry on Valkey. Each schedule stores a five-field cron expression and an IANA timezone. Seconds-level schedules and invalid timezones are rejected by the shared Zod contract before persistence or queueing.

## API and permissions

- `GET /api/schedules` lists schedules in the authenticated user's workspace.
- `POST /api/schedules` creates a schedule for an enabled, non-archived automation in that workspace.
- `PATCH /api/schedules/:id` enables or pauses a schedule.
- `DELETE /api/schedules/:id` deletes it.

Create, update and delete require the `ADMIN` or `OPERATOR` role. Schedule queries always include the authenticated workspace ID. Audit records are written for schedule lifecycle changes.

## Execution and duplicate handling

The API re-registers enabled schedules at startup, disables schedules whose automation is no longer enabled, and removes scheduler entries with no active database record. The worker rechecks schedule, workspace, and automation state before creating an execution. It derives a stable SHA-256 key from the schedule ID and BullMQ occurrence ID and stores that value in the execution's unique `jobId` field, so a retried occurrence will not create a second run.

Every scheduled run becomes a persisted execution and then follows the same browser worker path as a manually started automation. `nextRunAt` and `lastRunAt` are updated from the cron expression and timezone.

## Missed occurrences

Missed times are skipped. When the API starts, it registers the next future occurrence; it does not enqueue a burst of runs for downtime. A scheduled run whose automation is paused or archived is ignored. The next scheduled occurrence is still calculated by BullMQ.

## Verification limits

Contract tests cover cron syntax, timezone validation, and deterministic next-run calculation. PostgreSQL/Valkey were unavailable, so queue registration, restart reconciliation, scheduled browser execution, and failure/retry behavior have not been exercised end to end.
