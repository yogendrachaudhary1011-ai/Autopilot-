# Threat model

## Assets

- User sessions, password hashes, workflow input values, workspace records, target-site access, execution artifacts, and encryption keys.

## Adversaries and abuse cases

- An unauthenticated caller attempting account discovery or password guessing.
- An authenticated user attempting cross-workspace reads or unauthorized execution control.
- A malicious or compromised target page attempting browser SSRF, redirects, WebSocket access, downloads, or resource exhaustion.
- A worker/API compromise attempting access to host services, secrets, or another browser context.
- Accidental exposure through logs, screenshots, backups, proxy headers, or public service ports.

## Mitigations present

Session and role guards; workspace-scoped queries; login throttling; CSRF checks; URL/IP/redirect/WebSocket filtering; per-job browser contexts; execution limits; encrypted workflow fill values; screenshot suppression for fill workflows; artifact authorization; and container hardening in Compose.

## Residual risks

- The worker does not have kernel-level egress filtering, so application-level destination checks are not a complete host network boundary.
- A Playwright/browser exploit could reach services reachable from the worker network; deployment-level segmentation is required.
- Full recorder secret-field detection, resource quotas, user administration, network profiles, and process isolation are incomplete.
- Docker and multi-workspace security journeys have not been tested in this environment.

Track remediation status in [REQUIREMENTS_TRACEABILITY.md](REQUIREMENTS_TRACEABILITY.md). Report security issues privately to the maintainer using the process in [SECURITY.md](../SECURITY.md).
