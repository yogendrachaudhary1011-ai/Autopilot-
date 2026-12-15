# AutoPilot Web

AutoPilot Web is a self-hosted browser automation service. The current implementation provides an authenticated dashboard, persisted automation configuration, a queued Playwright worker, workflow editing, recurring schedules, a built-in local fixture, and execution evidence. Browser access is restricted to explicitly approved hosts, with private network destinations blocked by default.

## Requirements

- Node.js 22.12 or newer
- pnpm 12.29.0
- Docker Compose (for PostgreSQL and Valkey)
- Chromium installed with `pnpm playwright:install`

## Start locally

```powershell
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))" # replace AUTOPILOT_ENCRYPTION_KEY in .env
pnpm install --frozen-lockfile
docker compose up -d postgres valkey
pnpm db:generate
pnpm db:migrate
pnpm playwright:install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). On the first visit, create the initial administrator. API health is available at [http://localhost:3001/api/health](http://localhost:3001/api/health). The API refuses unsafe or unapproved browser destinations. Use the built-in fixture at `/demo-fixture` to try a local run.

The example encryption key is for local development only. Generate a private 32-byte key before starting; keep it backed up because saved workflow fill values cannot be decrypted without it. For production deployment, replace every development secret, set `TRUST_PROXY_HOPS=1` when requests pass through the bundled Nginx proxy, set `NEXT_PUBLIC_ENABLE_FIXTURE=false`, configure TLS, and mount persistent database, Valkey, and artifact volumes. See [deployment](docs/DEPLOYMENT.md) and [security](SECURITY.md).

## Workspace

| Path                         | Responsibility                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `apps/web`                   | Next.js dashboard and local test fixture                                                  |
| `apps/api`                   | Authenticated NestJS API, validation, queue and schedule orchestration, Socket.IO gateway |
| `apps/worker`                | BullMQ consumer and isolated Playwright sessions                                          |
| `packages/contracts`         | Shared Zod request and response schemas                                                   |
| `packages/security`          | URL and destination guardrails                                                            |
| `packages/automation-engine` | Deterministic automation modes and workflow interpreter                                   |
| `packages/database`          | Prisma schema, migrations, and persistence client                                         |
| `infrastructure`             | Docker, proxy, and operations scripts                                                     |

## License

The project source is licensed under MIT. Dependency licenses are recorded in [docs/DEPENDENCY_LICENSES.md](docs/DEPENDENCY_LICENSES.md). User instructions are in [docs/USER_GUIDE.md](docs/USER_GUIDE.md); administrator steps are in [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md). The supplied Android APK is a reference input only and is not redistributed or used as source code.

## Status

This repository is still in implementation and is not release-ready. The [progress log](IMPLEMENTATION_PROGRESS.md), [requirements traceability](docs/REQUIREMENTS_TRACEABILITY.md), and [final audit](docs/FINAL_AUDIT.md) record evidence and open gaps. Docker/database-backed journeys, recorder, complete account lifecycle, network profiles, and several workflow requirements remain incomplete.
