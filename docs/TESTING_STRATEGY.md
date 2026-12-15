# Testing strategy

## Local checks

```powershell
pnpm install --frozen-lockfile
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
pnpm --filter @autopilot/database exec prisma validate --config prisma.config.ts
```

The local suite currently contains 13 passing unit/contract tests: workflow/API security (5), automation/schedule/account contracts (6), and workflow engine behavior (2). The production build, lint, type check, Prisma schema validation, and frozen lockfile install passed on 2026-12-15.

## Required release testing that remains

- API integration tests against PostgreSQL and Valkey, including setup, roles, workspace isolation, queue errors, schedule reconciliation, and scheduler occurrence idempotency.
- Playwright journeys against the local fixture for each mode, workflow, screenshot/artifact access, pause/resume/stop, and recurring schedules.
- Browser worker isolation tests for redirects, private DNS answers, WebSockets, downloads, and outbound egress enforcement.
- Worker/API crash, expired lease, duplicate delivery, graceful shutdown, and backup/restore tests.
- Accessibility, responsive layout, load, resource-limit and dependency/license audits.

PostgreSQL, Valkey and Docker were unavailable during the current verification, so these integration and deployment checks have not been run. Coverage was not measured; do not infer a coverage percentage from the test count.
