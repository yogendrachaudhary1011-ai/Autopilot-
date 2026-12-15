# Security model

## Trust boundaries

The browser UI is untrusted. The API authenticates each request, validates inputs, checks role and workspace ownership, persists user actions, and queues jobs. The worker is the only service that launches Playwright. It treats every target page and browser response as untrusted input.

## Implemented controls

- Session cookies are HTTP-only, same-site, and backed by hashed session tokens. Passwords use Node.js scrypt. Login failures are counted in Valkey using hashed IP/email keys.
- Administrators are restricted to users in their own workspace. Disabling a user revokes that user's sessions, password changes revoke the user's other sessions, and a serialized workspace-level check prevents demoting or disabling the last enabled administrator.
- Mutating HTTP requests pass CSRF validation. API and socket authorization use the session and workspace identity.
- User-owned database reads include the authenticated workspace ID. Automation, schedule, execution, workflow and artifact APIs enforce workspace ownership.
- Target URLs and redirects are checked against explicit approved hosts. Private, loopback, link-local, multicast and metadata destinations are denied by default. WebSocket targets receive corresponding validation.
- Saved workflow fill values use AES-256-GCM with `AUTOPILOT_ENCRYPTION_KEY`; API responses redact them. Screenshots are not captured for workflows containing fill steps.
- The worker runs Chromium without a public debugging endpoint and rejects downloads. The Compose worker has a read-only filesystem, reduced capabilities, seccomp profile and resource limits.

## Assumptions and limitations

The application request filters and Chromium host resolver rules do not replace kernel-level egress controls. The Compose `worker-egress` bridge does not limit the worker to the approved IP ranges. Network profiles and tenant-specific process isolation are not implemented. Validate the proxy topology before setting `TRUST_PROXY_HOPS`; an incorrect value changes which client IP the login limiter trusts. Firefox and WebKit are disabled.

The security controls have unit-test coverage, but no external penetration test, live deployment review, or full multi-tenant integration test has been completed. This document is not a security certification.
