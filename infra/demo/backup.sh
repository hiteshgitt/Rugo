#!/usr/bin/env bash
# Nightly dump on the demo server, kept 7 days. Same disk as the database: protects against mistakes, not disk loss.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
# A failed backup is sent to the alerts chat when Telegram is set up in app.env (the token never goes on a command line).
failed() {
  token=$(sed -n 's/^ALERT_TELEGRAM_BOT_TOKEN=//p' app.env)
  chat=$(sed -n 's/^ALERT_TELEGRAM_CHAT_ID=//p' app.env)
  [ -n "$token" ] && [ -n "$chat" ] || return 0
  printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$token" |
    curl -sS -m 15 -o /dev/null -K - --data-urlencode "chat_id=$chat" \
      --data-urlencode "text=Rugo: 🔴 the nightly database backup failed. See /opt/rugo/backup.log." || true
}
trap failed ERR
mkdir -p backups
file="backups/rugo-$(date -u +%Y%m%dT%H%M%SZ).dump"
# Separate lines: a failure inside an "a && b" list would neither stop the script nor trigger the alert.
docker compose exec -T postgres pg_dump -U postgres -Fc rugo > "$file.partial"
mv "$file.partial" "$file"
# Recorded for Staff > Operations > Pilot readiness.
docker compose exec -T postgres psql -U postgres -d rugo -q -c \
  "insert into ops_marks (key, at) values ('backup', now()) on conflict (key) do update set at = now()"
find backups -name 'rugo-*.dump' -mtime +7 -delete
