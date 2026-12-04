# Demo server (Oracle, test data only)

Set up 2026-11-26 at `https://rugo.ruyalab.com`. **Not for real customers**: one 1 GB server, database on the same
machine, backups on the same disk. Real customers need the managed setup in the [hosting plan](../planning/hosting-plan.md).

## Where it is

- Oracle account (home region Mumbai), compartment **`rugo`**, kept apart from the account's other projects.
- Quota **`rugo-free-only`** allows one Always Free `VM.Standard.E2.1.Micro` and 50 GB of disk in `rugo`; every paid
  server type is set to zero, so nothing in `rugo` can be billed by mistake. Other Oracle services are not covered by
  the quota; do not create any in `rugo`.
- Network `rugo-vcn`: the only open port is SSH (22), from the founder's office IP. No web ports are open.
- Server `rugo-demo`, Ubuntu 24.04, 2 GB swap, Docker. SSH: `ssh rugo-demo` (key `~/.ssh/rugo_demo_oracle`).
- Web traffic arrives through **Cloudflare Tunnel `rugo-demo`** (id `d7449753-…`): the server connects out to
  Cloudflare, and Cloudflare serves HTTPS for `rugo.ruyalab.com` (a proxied CNAME to the tunnel). The tunnel's
  credentials file is `/opt/rugo/tunnel.json` (mode 400); it can run only this tunnel. Revoke it by deleting the tunnel.

## What runs

`/opt/rugo` on the server, from `infra/demo/`: PostgreSQL 18, web, worker, voice gateway and the tunnel connector,
each with a memory cap. The tunnel sends `/live` (WebSocket) to the voice gateway and everything else to the web app.
Fixed script audio is kept in the `script_audio` volume.
Postgres listens on the server's loopback only. Web and worker run read-only as a non-root user. Simulation is off
(it is refused on a public address), so nothing that needs a phone, message or payment vendor works.

Secrets are made on the server by `setup.sh` (`.env`, `app.env`, `jobs.env`, mode 600) and never leave it.

The staff voice test is on (`VOICE_TEST_ENABLED=true` and `GEMINI_API_KEY` added to `app.env` by hand; see
[voice test](voice-test.md)). Free-tier Gemini: test speech only.

SSH is allowed from the office IPs (27.107.42.238 and 103.182.146.9; the office switches between two lines) and
223.238.183.185 (added 2026-12-05). If it times out, check the current IP (`curl -4 ifconfig.me`) and update the
port 22 rules in `rugo-sl` (Oracle).

## Deploy a new version

```bash
V=$(git rev-parse --short HEAD)
for t in web worker voice-gateway; do docker build --target $t -t rugo-$t:$V .; done
docker save rugo-web:$V rugo-worker:$V rugo-voice-gateway:$V | gzip -1 | ssh rugo-demo 'gunzip | docker load'
scp infra/demo/{compose.yaml,cloudflared.yml,setup.sh,backup.sh} rugo-demo:/opt/rugo/
ssh rugo-demo "/opt/rugo/setup.sh $V"   # bootstrap (idempotent), migrate, restart
```

## Staff accounts

Run the normal script through an SSH tunnel; the database is never exposed:

```bash
ssh -f -N -L 127.0.0.1:55532:127.0.0.1:5432 rugo-demo
DATABASE_URL="<app URL from /opt/rugo/app.env, host 127.0.0.1:55532>" \
  pnpm --filter @rugo/web exec tsx scripts/create-staff.ts <email> <role> <name>
```

Close the tunnel afterwards. Two-step login is set up at first sign-in.

## Backups

`backup.sh` runs nightly at 21:30 UTC (03:00 India) and keeps 7 days in `/opt/rugo/backups`. Same disk as the
database. Restore by hand with `pg_restore` into a fresh database; not yet rehearsed on this server.

## Removing it

Delete the `rugo` compartment's server, then network, then the compartment and the quota. Delete the `rugo-demo`
tunnel and the `rugo` DNS record in Cloudflare, and the `rugo-demo` entry in `~/.ssh/config`.

## Note for the other tunnel on this machine

`~/.cloudflared/config.yml` belongs to the `hyrix-llm` tunnel. Run `cloudflared tunnel route dns` for Rugo with
`--config /dev/null` and the tunnel id, or it will route the name to `hyrix-llm` instead (this happened once and was
corrected).
