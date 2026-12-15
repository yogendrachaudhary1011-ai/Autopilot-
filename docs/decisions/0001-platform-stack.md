# ADR 0001: Platform stack

Date: 2026-12-14

## Decision

Use the requested TypeScript monorepo architecture: Next.js 16.5.1 / React 19.3.1, NestJS 12.6.3, Playwright 1.66.0, PostgreSQL through Prisma 7.10.1, BullMQ 6.7.14 with Valkey, Socket.IO 4.8.4, Zod 4.6.7, XYFlow 13.1.0, and pnpm 12.29.0. Versions were read from the npm registry on 2026-12-14. Prisma 8 was still a release candidate then, so the stable Prisma 7 line was selected.

Use TypeScript 5.9.3 for compatibility with Nest's decorator metadata and `experimentalDecorators`. TypeScript 7.0.2 was the current registry version, but it is not selected until its decorator/runtime behavior is verified against Nest and the Prisma toolchain.

## Compatibility evidence

- Nest 12.6.3 declares Node >=20 and peers on Nest 12, RxJS 7.1+, and reflect-metadata.
- Next 16.5.1 declares Node >=20.9 and supports React 18.2 or React 19.
- Prisma Client 7.10.1 declares Node 20.19, 22.12, or >=24.
- The repository engine requirement is Node >=22.12.

## Consequences

The Prisma 7 driver adapter and configuration file are required. The deployment image must use a supported Node LTS. A complete dependency license inventory must be regenerated after the lockfile exists.
