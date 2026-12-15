# Product requirements

This document translates the user's attached master brief into implementation requirements. The original brief is the source of the full details; this summary records the delivery boundaries for this repository.

## Product goal

Build an independent, self-hosted web platform for authorized browser automation. It uses a Next.js dashboard, NestJS API, Playwright worker, PostgreSQL persistence, BullMQ/Valkey jobs, and deterministic user-authored logic. It must not bypass CAPTCHAs, evade anti-bot systems, falsify fingerprints, rotate public proxies, or automate artificial ad engagement.

## Product areas

1. Authentication, first-admin setup, role permissions, workspace boundaries, and audit records.
2. Automation CRUD, six execution modes, async jobs, pause/resume/cancel, retry and deadline policy.
3. Isolated Playwright sessions, multiple tabs, approved-host navigation, screenshots, and status preview.
4. Visual workflow editor and recorder with validated nodes, versioning, bounded loops, and safe execution.
5. Recurring schedules, execution history, artifacts, metrics, import/export, settings, and recovery.
6. Docker deployment, health monitoring, backup/restore instructions, and complete user/admin/security documentation.

## Acceptance evidence

Each requirement is tracked in [REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md). A requirement is complete only when working code and direct verification evidence exist. UI-only controls, mocks, fabricated metrics, and untested claims do not count as completion.
