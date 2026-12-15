# Repository guide

- Keep browser execution in `apps/worker`; the API and UI must not launch browsers.
- Validate API inputs with the shared Zod contracts before persistence or queueing.
- Every database query for user-owned records must include the authenticated workspace ID.
- Keep outbound browser requests within the automation's explicit host allowlist. Reject private, loopback, link-local, multicast, and metadata IP ranges by default.
- Pin dependencies exactly and commit the pnpm lockfile.
- Do not use fabricated metrics or pretend queued/running browser evidence exists.
- Keep `IMPLEMENTATION_PROGRESS.md` and `docs/REQUIREMENTS_TRACEABILITY.md` current with verified evidence.
- Never place credentials, session tokens, or password material in logs or screenshots.
