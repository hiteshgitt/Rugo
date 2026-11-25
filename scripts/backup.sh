#!/usr/bin/env bash
# Dumps the local compose database to backups/. Production backups use the managed provider.
set -euo pipefail
cd "$(dirname "$0")/.."
db="${1:-rugo_dev}"
umask 077
mkdir -p backups
out="backups/${db}-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$out.partial"' EXIT
docker compose exec -T postgres pg_dump -U postgres -Fc "$db" > "$out.partial"
mv "$out.partial" "$out"
echo "$out"
