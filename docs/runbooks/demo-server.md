# Demo server (Oracle, test data only)

Set up 2026-11-26 at `https://rugo.ruyalab.com`; moved 2026-12-11 to a larger server. **Not for real customers**: one
server, database on the same machine, backups on the same disk. Real customers need the managed setup in the
[hosting plan](../planning/hosting-plan.md).

## Where it is

- Oracle account (home region Mumbai), server **`rugo-demo-arm`** (root compartment): Always Free `VM.Standard.A1.Flex`,
  3 CPUs (ARM, aarch64), 18 GB memory, 48 GB disk, Ubuntu, Docker. SSH: `ssh rugo-demo` (`ubuntu@130.210.16.136`, key
  `~/.ssh/ruyaflow_oracle`). Do not grow it: with `ruyalab-apps` it uses the account's whole free ARM allowance
  (4 CPUs / 24 GB), and the account is pay-as-you-go.
- This server ran the HYRIX self-hosted model (`hyrix-llm`) until 2026-12-11; HYRIX is on hold and its model, setup
  script and secrets are kept on the founder's machine (`~/hyrix-llm/`). Restoring HYRIX there means sharing the server.
- Network: the VM's security list (`vcn-20261030-1154`) is shared with `ruyalab-apps` and `ruyalab-micro`, so leave it
  alone. It allows SSH from anywhere; the server's own firewall (`/etc/iptables/rules.v4`) then admits SSH only from
  the office IPs 27.107.42.238 and 103.182.146.9 (the office switches lines), 223.238.183.185 and the VCN
  (10.0.0.0/16). If SSH times out, check the current IP (`curl -4 ifconfig.me`), add it to that file and the live
  rules (or use the Oracle serial console). Postgres is on loopback only. No web ports are needed.
- Old server: the 1 GB `rugo-demo` (`VM.Standard.E2.1.Micro`, compartment **`rugo`**, quota `rugo-free-only`) was
  stopped 2026-12-11 with its data intact (`ssh rugo-demo-old` when started). Delete it after a week if not needed.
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

## Deploy a new version

```bash
# The server is ARM: build there (native, a few minutes) rather than on an x86 machine.
V=$(git rev-parse --short HEAD)
ssh rugo-demo 'rm -rf /opt/rugo/src && mkdir /opt/rugo/src'
git archive HEAD | ssh rugo-demo 'tar -x -C /opt/rugo/src'
ssh rugo-demo "cd /opt/rugo/src && for t in web worker voice-gateway; do docker build --target \$t -t rugo-\$t:$V . || exit 1; done"
scp infra/demo/{compose.yaml,cloudflared.yml,setup.sh,backup.sh,whatsapp-setup.sh,telegram-setup.sh} rugo-demo:/opt/rugo/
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

Stop the stack (`docker compose down` in `/opt/rugo`) on `rugo-demo-arm`. Delete the old server in the `rugo`
compartment, then its network, then the compartment and the quota. Delete the `rugo-demo`
tunnel and the `rugo` DNS record in Cloudflare, and the `rugo-demo` entry in `~/.ssh/config`.

## Note for the other tunnel on this machine

`~/.cloudflared/config.yml` belongs to the `hyrix-llm` tunnel. Run `cloudflared tunnel route dns` for Rugo with
`--config /dev/null` and the tunnel id, or it will route the name to `hyrix-llm` instead (this happened once and was
corrected).
