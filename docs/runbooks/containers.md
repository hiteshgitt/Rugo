# Containers

One `Dockerfile`, two images. Tested locally on 2026-11-26 against the Docker database; **not yet run on any cloud.**

```bash
docker build --target web -t rugo-web .
docker build --target worker -t rugo-worker .
```

| Image    | Runs                             | Notes                                                                                              |
| -------- | -------------------------------- | -------------------------------------------------------------------------------------------------- |
| `web`    | `node apps/web/server.js`        | Next standalone output, built only when `NEXT_OUTPUT=standalone`. Listens on `PORT` (default 3000) |
| `worker` | `node --import tsx src/index.ts` | Production dependencies only. Stops cleanly on SIGTERM                                             |

Both run as the `node` user. Code is owned by root; the web image can write only `apps/web/.next/cache`. Both work
with a read-only filesystem plus a writable `/tmp` (and the cache directory for web).

## Environment

The same variables as `.env.example`; pass them from the platform's secret store, never bake them into an image.
`web` and `worker` get `DATABASE_URL` (the restricted app role), `APP_URL`, `AUTH_SECRET`, `LOG_LEVEL`.
`SIMULATION_ENABLED` is refused on any non-local `APP_URL`.

## Database jobs

Run from the worker image, by hand, one release at a time:

```bash
# Once per new database: needs ADMIN_DATABASE_URL, MIGRATION_DATABASE_URL, DATABASE_URL
docker run --rm --env-file <secrets> rugo-worker node --import tsx db-scripts/db-bootstrap.ts
# Every release, before the new web and worker start: needs MIGRATION_DATABASE_URL, DATABASE_URL
docker run --rm --env-file <secrets> rugo-worker node --import tsx db-scripts/db-migrate.ts
```

Only these jobs get the owner or admin connection strings.

## Health

- `GET /api/v1/health` returns `{"data":{"status":"ok"}}` when the database answers; 503 otherwise. Use it as the
  web service's readiness and liveness check.
- The worker has no HTTP port. Its liveness is the heartbeat it writes every 30 seconds, shown on the staff operations
  page and checked by the alert loop. On Google Cloud, run it as a Cloud Run worker pool or as a service with a minimum
  of one instance (a service must also listen on a port; that is not built).

## Local check that was run

Migration job, then worker and web on the host network with `--read-only`: migrations applied, health OK, the
security-policy header carries a fresh nonce, the staff page loads, processes run as uid 1000, and `docker stop`
ends both at once (worker exit 0; web exit 143, the normal result of SIGTERM for the Next server).
