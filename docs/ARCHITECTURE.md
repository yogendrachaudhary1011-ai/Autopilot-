# Architecture

```text
Browser -> Next.js web -> authenticated NestJS API -> PostgreSQL (records, schedules)
                                         |          -> Valkey / BullMQ (jobs, schedule registry)
                                         |          -> Socket.IO events
                                         +-> Worker -> isolated Playwright context -> approved site
```

The web application never controls a browser directly. The API validates and persists requests, then creates durable queue jobs. Recurring schedules are persisted in PostgreSQL and registered as BullMQ job schedulers in Valkey; workers turn scheduled occurrences into persisted execution records. Workers own browser processes and enforce the job's host allowlist on navigation, subresource, and WebSocket requests. Browser instances are disposable; job state and evidence are persisted independently.

The initial threat boundary assumes a single self-hosted operator-controlled deployment. Multiple workspaces still require server-enforced ownership checks. Production installations should put API and dashboard behind TLS and keep PostgreSQL and Valkey on private networks. Compose does not supply kernel-level worker egress filtering; see [the security model](SECURITY_MODEL.md). Live schedule execution, container startup, and database-backed journeys have not been verified in this environment.
