# Hosting plan for India (paper only)

Written 2026-11-26 from public pages. **No cloud account was opened and nothing was paid.** Prices are rough; get a
calculator quote before deciding. This closes nothing on the go/no-go list by itself; it is the plan for the
"Hosting in India" line and decision D3 (managed, encrypted, point-in-time backups).

## What the code needs from hosting

| Piece                              | Why it matters                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Web app (Next.js, server-rendered) | A fresh nonce on every page for the security policy, so pages cannot be served as static files. Any container host works                     |
| Worker (pg-boss)                   | Always running: outbox, retries, transcript purge, heartbeat. Not a request-driven process                                                   |
| Voice gateway (not built yet)      | Holds a phone call's audio stream for minutes. Needs long-lived WebSockets and must run in India ([vendor comparison](vendor-comparison.md)) |
| PostgreSQL 18                      | Our migrations, triggers and two roles. `pnpm db:bootstrap` needs a user that can create roles; it never asks for superuser                  |
| Backups                            | Managed, encrypted, point-in-time, with a copy in a second Indian region; a restore must be proven on the real service                       |
| Secrets                            | `DATABASE_URL` (app and owner), `AUTH_SECRET`, later vendor keys and webhook secrets. Never in the repo or images                            |
| Alerts that reach a person         | Go/no-go requires it; today alerts only reach logs and the console                                                                           |

## Options

| Option                                  | Database                                                                                                                                                                      | Web, worker, gateway                                                                                                                                                | For                                                                                                                           | Against                                                                                                             |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Google Cloud, Mumbai (asia-south1)**  | Cloud SQL: PostgreSQL 18 generally available since 16 Dec 2025 ([release notes](https://docs.cloud.google.com/sql/docs/postgres/release-notes?hl=en)); point-in-time recovery | Cloud Run for all three; worker and gateway kept warm with a minimum instance, billed at an idle rate ([pricing](https://cloud.google.com/run/pricing/?authuser=2)) | Only option where PostgreSQL 18 is confirmed. Delhi (asia-south2) for a backup copy. Same cloud as the Google speech fallback | Mumbai's Cloud Run price tier is listed inconsistently; check. Gateway call length vs request time limit to confirm |
| Azure, Central India (Pune)             | Flexible Server; smallest tier about $18/month in Central India per a [third-party tracker](https://www.bytebase.com/dbcost/azure-flexible/instance/B1ms/), storage extra     | Container Apps                                                                                                                                                      | Region is in the pilot city                                                                                                   | PostgreSQL 18 in this region not confirmed. Prices hidden on Microsoft's pages                                      |
| AWS, Mumbai (ap-south-1)                | RDS for PostgreSQL; small instances from about $12/month elsewhere per a [tracker](https://www.bytebase.com/dbcost/rds/instance/db.t4g.micro/)                                | ECS Fargate                                                                                                                                                         | Widest choice; Hyderabad for a backup copy                                                                                    | PostgreSQL 18 in Mumbai not confirmed. More pieces to wire up for one person                                        |
| E2E Networks (Indian, MeitY-empanelled) | Managed PostgreSQL, but its [docs](https://docs.e2enetworks.com/database/database.html) list versions up to 15 only                                                           | Virtual machines                                                                                                                                                    | Indian company; government empanelment                                                                                        | **Ruled out** while PostgreSQL 18 is not offered                                                                    |
| One rented server, database on it       | Self-managed                                                                                                                                                                  | Same server                                                                                                                                                         | Cheapest                                                                                                                      | **Ruled out**: no managed point-in-time backups; one person on call for everything                                  |

## Recommendation

**Google Cloud in Mumbai**, unless the lawyer or a vendor term says otherwise:

- **Database:** Cloud SQL PostgreSQL 18, private IP only, automated backups with point-in-time recovery, encryption at
  rest (default; customer keys later if the lawyer asks), deletion protection on. Start without high availability for
  the pilot (10 requests a day); add it before growth.
- **Backup copy:** daily export to a storage bucket in Delhi, with object versioning and a retention lock.
- **Runtime:** three Cloud Run services built from the same repo: `web`, `worker` (minimum one instance, CPU always on),
  and later `voice-gateway` (minimum one, WebSockets). Connect to the database through the Cloud SQL connector; the
  app's database user is the restricted role, never the owner.
- **Migrations:** a one-off Cloud Run job using the owner role, run by hand on each release.
- **Secrets:** Secret Manager, read only by the service that needs it.
- **Access:** two-step login on the Google account; no long-lived keys; billing budget alerts at 50%, 90% and 100%.
- **Alerts to a person:** Cloud Monitoring on the worker heartbeat, error rate and database health, sent by email and
  SMS to the founder's phone.
- **Staff email:** still to choose (sign-in and alerts).

Rough monthly cost for the pilot: a small database, two warm small services and storage, in the order of **tens of
dollars a month** before GST. Confirm with the Google pricing calculator for Mumbai; do not budget from this line.

## Restore test on the real service

Our `pnpm db:restore-test` uses Docker locally. On Cloud SQL the proof is:

1. Restore last night's backup, and separately a point-in-time 1 hour ago, into a **new** instance.
2. Run `pnpm db:bootstrap` against it (roles are not in a backup on all paths; check), then the same table, trigger and
   grant comparison the local script makes.
3. Confirm the app role still cannot update or delete append-only tables.
4. Record time taken and data lost; delete the scratch instance.

Do this before the pilot and then every quarter. Add the steps to `docs/runbooks/backup-restore.md` once they have run.

## Code changes this will need

- **Done, tested locally only:** container images for web and worker, non-root, read-only filesystem; database jobs
  in the worker image; health endpoint already existed ([containers runbook](../runbooks/containers.md)).
- **Not started:** an HTTP port for the worker if it runs as a Cloud Run service rather than a worker pool; confirm
  the redaction holds in Cloud Logging; the voice gateway.

## Blocked on the founder

Choosing the cloud, opening the account with two-step login and budget alerts, paying for it, and a lawyer's view on
whether any vendor processing outside India is acceptable.
