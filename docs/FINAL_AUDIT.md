# Final audit — 2026-12-15

This is an evidence-based implementation review. No separate reviewer agent completed an audit, and this is not a release sign-off.

| ID      | Severity | Finding                                                                       | Evidence / impact                                                                                                                                                                             | Status                                 |
| ------- | -------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| APW-001 | MAJOR    | Worker outbound egress is not constrained by an OS-level allowlist            | Request routing and Chromium DNS rules exist, but Compose's `worker-egress` bridge allows general egress. A browser or application-filter bypass could reach addresses visible to the worker. | OPEN; deployment-level policy required |
| APW-002 | MAJOR    | Full browser manager, continuous preview and interaction recorder are missing | UI exposes persisted screenshot preview and execution controls; it does not provide full tab management, interactive streaming, or recording-to-workflow.                                     | OPEN                                   |
| APW-003 | MAJOR    | Workspace isolation lacks a database-backed integration test                  | Code queries use workspace IDs and role checks, but PostgreSQL/Valkey were unavailable for adversarial cross-workspace verification.                                                          | OPEN                                   |
| APW-004 | MAJOR    | Worker recovery does not resume from browser checkpoints                      | Expired leases are marked failed to avoid unsafe replay. Safe checkpoint restore is not implemented or verified.                                                                              | OPEN                                   |
| APW-005 | MAJOR    | Docker and migration operations are unverified                                | Docker was not installed and PostgreSQL was unavailable. Image startup paths were corrected from build output paths, but the image and Compose runtime were not launched.                     | OPEN                                   |
| APW-006 | MAJOR    | Account lifecycle is incomplete                                               | Admin user list/create/role/disable controls and password changes now exist. Password recovery, account deletion, full session administration, and a live authorization test remain absent.   | OPEN                                   |
| APW-007 | MAJOR    | Workflow requirements are only partially implemented                          | Basic XYFlow editing and a small deterministic node set exist; recorder, branching/loops, templates, import/export, undo/redo, and complete graph validation are missing.                     | OPEN                                   |
| APW-008 | MINOR    | Full dependency license and vulnerability audit is not complete               | Direct dependency license notes exist, but a transitive inventory and full audit have not been produced.                                                                                      | OPEN                                   |
| APW-009 | MINOR    | Runtime/coverage acceptance evidence is missing                               | 13 unit/contract tests, lint, type check, build, Prisma validation, and frozen install pass. No integration/E2E suite or coverage report is available.                                        | OPEN                                   |

## Remediation completed in this pass

- Added contract-validated schedules with timezone-aware cron parsing, persisted execution creation, duplicate occurrence keys, API startup reconciliation, and schedule UI controls.
- Added workspace-scoped admin user management, last-admin safeguards, session revocation when an account is disabled, and signed-in password changes.
- Fixed a nullable preview TypeScript error found in the fresh type check.
- Corrected API and worker Docker commands to match the verified `dist/apps/...` build output.
- Updated progress/traceability and added schedule, deployment, API, security, threat, and testing documentation.

## Release recommendation

Not release-ready. All `MAJOR` findings remain open, and the full product acceptance criteria remain incomplete. See [implementation progress](../IMPLEMENTATION_PROGRESS.md) for runtime limitations and verification commands.
