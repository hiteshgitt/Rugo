#!/usr/bin/env bash
# Runs on the demo server in /opt/rugo. Creates secrets once (never printed), then starts or updates the stack.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
domain=${RUGO_DOMAIN:-rugo.ruyalab.com}
rand() { openssl rand -hex 24; }
if [ ! -f .env ]; then
  printf 'POSTGRES_PASSWORD=%s\n' "$(rand)" > .env
fi
if [ ! -f app.env ]; then
  owner=$(rand); app=$(rand)
  printf 'DATABASE_URL=postgres://rugo_app:%s@postgres:5432/rugo\nAPP_URL=https://%s\nAUTH_SECRET=%s\nLOG_LEVEL=info\n' \
    "$app" "$domain" "$(openssl rand -base64 32)" > app.env
  printf 'MIGRATION_DATABASE_URL=postgres://rugo_owner:%s@postgres:5432/rugo\n' "$owner" > jobs.env
fi
# Shared by the web app (signs call tickets) and the voice gateway (checks them).
grep -q '^VOICE_GATEWAY_SECRET=' app.env || printf 'VOICE_GATEWAY_SECRET=%s\n' "$(openssl rand -hex 32)" >> app.env
version=${1:?usage: setup.sh <image version>}
sed -i '/^RUGO_VERSION=/d' .env && echo "RUGO_VERSION=$version" >> .env

docker compose up -d postgres --wait
. ./.env
admin="postgres://postgres:${POSTGRES_PASSWORD}@postgres:5432/postgres"
docker compose run --rm --no-deps -e ADMIN_DATABASE_URL="$admin" \
  -e MIGRATION_DATABASE_URL="$(sed -n 's/^MIGRATION_DATABASE_URL=//p' jobs.env)" \
  worker node --import tsx db-scripts/db-bootstrap.ts
docker compose run --rm --no-deps \
  -e MIGRATION_DATABASE_URL="$(sed -n 's/^MIGRATION_DATABASE_URL=//p' jobs.env)" \
  worker node --import tsx db-scripts/db-migrate.ts
docker compose up -d --remove-orphans
