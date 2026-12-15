# Deployment

## Local development

Requirements: Node.js 22.12 or newer, pnpm 12.29.0, Docker Compose, and enough disk space for the Chromium browser.

1. Copy `.env.example` to `.env` and replace `AUTOPILOT_ENCRYPTION_KEY` with a private 32-byte key:

   ```powershell
   Copy-Item .env.example .env
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

2. Install dependencies and start PostgreSQL and Valkey:

   ```powershell
   pnpm install --frozen-lockfile
   docker compose up -d postgres valkey
   pnpm db:generate
   pnpm db:migrate
   pnpm playwright:install
   pnpm dev
   ```

3. Open `http://localhost:3000` and create the first administrator. The API health endpoint is `http://localhost:3001/api/health`.

The local fixture is available only in development when `ENABLE_LOCAL_FIXTURE=true`. It is served by the worker at `http://localhost:3002/demo-fixture`.

## Compose deployment

Set private values in `.env` before starting services. The API and worker require the same 64-character hexadecimal `AUTOPILOT_ENCRYPTION_KEY`. Do not use the example database, Valkey, or encryption secrets for a shared deployment.

```powershell
docker compose up --build -d
```

The app, API, database, Valkey and worker ports are bound to loopback by default. For the optional Nginx `production` profile, provide `certs/fullchain.pem` and `certs/privkey.pem`, set `TRUST_PROXY_HOPS=1`, and run:

```powershell
docker compose --profile production up --build -d
```

The Compose files, image startup paths, TLS proxy and service health checks have not been exercised in this environment because Docker is unavailable. Review `docker-compose.yml` and `infrastructure/nginx/default.conf` for the current configuration and validate them in the target deployment before exposing the service.

## Configuration and security

- `AUTOPILOT_ENCRYPTION_KEY`: required 32-byte key in hexadecimal; back it up separately from the database.
- `DATABASE_URL`, `REDIS_URL`: PostgreSQL and Valkey connection strings.
- `TRUST_PROXY_HOPS`: number of trusted proxy hops, from 0 to 5; match this to the actual path before the API.
- `ENABLE_LOCAL_FIXTURE`: enable the exact local test fixture only in development.
- `MAX_CONCURRENT_BROWSERS`, `MAX_EXECUTION_SECONDS`: worker limits.
- `ARTIFACTS_DIR`: execution evidence storage path.

The Compose worker has process/container resource limits and application request filtering. The Compose network does not impose a host-level IP egress allowlist; add an OS or orchestration network policy before running untrusted workloads.
