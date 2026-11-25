#!/usr/bin/env bash
# Takes a backup, restores it into a scratch database and proves data, triggers and grants survived.
set -euo pipefail
cd "$(dirname "$0")/.."
db="${1:-rugo_dev}"
scratch="rugo_restore_test_$$"
psql() { docker compose exec -T postgres psql -U postgres -qAtX -v ON_ERROR_STOP=1 "$@"; }
trap 'psql -c "drop database if exists $scratch" >/dev/null' EXIT

# Row count and content hash for every application table.
fingerprint() {
  local tables t
  tables=$(psql -d "$1" -c "select quote_ident(tablename) from pg_tables where schemaname='public' order by 1" </dev/null)
  for t in $tables; do
    psql -d "$1" -c "select '$t', count(*), md5(coalesce(string_agg(md5(x::text), '' order by md5(x::text)), '')) from public.$t x" </dev/null
  done
  psql -d "$1" -c "select tgname from pg_trigger where not tgisinternal order by 1" </dev/null
  psql -d "$1" -c "select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema='public' order by 1,2,3" </dev/null
}

before=$(fingerprint "$db")
file=$(bash scripts/backup.sh "$db")
after=$(fingerprint "$db")
[ "$before" = "$after" ] || { echo "Database changed during the test; stop writers and retry" >&2; exit 1; }
psql -c "create database $scratch" </dev/null
docker compose exec -T postgres pg_restore -U postgres --exit-on-error -d "$scratch" < "$file"
restored=$(fingerprint "$scratch")
if [ "$before" != "$restored" ]; then
  diff <(echo "$before") <(echo "$restored") >&2 || true
  echo "RESTORE TEST FAILED" >&2; exit 1
fi
echo "RESTORE TEST PASSED: $file ($(echo "$before" | grep -c '|[0-9]*|[0-9a-f]\{32\}$') tables matched)"
