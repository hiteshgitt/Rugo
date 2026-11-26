#!/usr/bin/env bash
# Nightly dump on the demo server, kept 7 days. Same disk as the database: protects against mistakes, not disk loss.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
mkdir -p backups
file="backups/rugo-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T postgres pg_dump -U postgres -Fc rugo > "$file.partial" && mv "$file.partial" "$file"
find backups -name 'rugo-*.dump' -mtime +7 -delete
