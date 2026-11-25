# Rugo

Just ask Rugo. India-first, voice-first service execution. **Status: Phases 4 and 5 in progress, vendor-free parts only. Not live.**

## Set up

Needs Node 24, pnpm 10 and Docker.

```bash
pnpm install
cp .env.example .env        # then set AUTH_SECRET: openssl rand -base64 32
pnpm db:up && pnpm db:bootstrap && pnpm db:migrate
pnpm staff:create you@example.com admin "Your Name"   # prints a one-time password
pnpm dev                    # http://localhost:3000/staff
pnpm dev:worker             # second terminal
```

## Check

```bash
pnpm format:check && pnpm lint && pnpm typecheck
pnpm test && pnpm test:integration
pnpm build && pnpm test:e2e
pnpm db:restore-test
```

Integration and e2e tests rebuild `rugo_test` and `rugo_e2e`; they never touch `rugo_dev`.

## Layout

| Path                | Purpose                                                         |
| ------------------- | --------------------------------------------------------------- |
| `apps/web`          | Next.js UI and `/api/v1`                                        |
| `apps/worker`       | Outbox dispatch and jobs                                        |
| `packages/core`     | Business rules and ports; no frameworks or SDKs (lint-enforced) |
| `packages/adapters` | Vendor adapters; simulated discovery only so far                |
| `packages/db`       | Schema, migrations, repositories, queue                         |
| `packages/config`   | Environment, logging, redaction                                 |
| `docs`              | Source documents, decisions, progress, runbooks                 |
