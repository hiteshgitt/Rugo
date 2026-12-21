#!/usr/bin/env bash
# Telegram sign-in bot: saves its settings to /opt/rugo/app.env, restarts web and registers the webhook.
# Run on the demo server: /opt/rugo/telegram-setup.sh   (the token is typed here and never leaves the server)
set -euo pipefail
cd /opt/rugo
ENV=app.env
HOOK=https://rugo.ruyalab.com/api/v1/webhooks/telegram-sign-in

read -rsp "Bot token from @BotFather (hidden): " token; echo
[[ "$token" =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]] || { echo "That does not look like a bot token."; exit 1; }
read -rp "Bot username, without @ (e.g. RugoSignInBot): " name
name=${name#@}
[[ "$name" =~ ^[A-Za-z][A-Za-z0-9_]{3,31}$ ]] || { echo "That is not a bot username."; exit 1; }

# Check the token works and belongs to this bot (the token is sent only to Telegram).
me=$(curl -s "https://api.telegram.org/bot$token/getMe")
echo "$me" | grep -q "\"username\":\"$name\"" || { echo "Telegram does not know this token as @$name."; exit 1; }

secret=$(grep -E '^SIGNIN_TELEGRAM_WEBHOOK_SECRET=' "$ENV" | tail -1 | cut -d= -f2- || true)
[ -n "$secret" ] || secret=$(openssl rand -hex 24)

cp -p "$ENV" "$ENV.bak-$(date -u +%Y%m%dT%H%M%SZ)"
set_var() {
  local tmp; tmp=$(mktemp)
  grep -vE "^$1=" "$ENV" > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  cat "$tmp" > "$ENV"; rm -f "$tmp"
}
set_var SIGNIN_TELEGRAM_BOT_TOKEN "$token"
set_var SIGNIN_TELEGRAM_BOT_NAME "$name"
set_var SIGNIN_TELEGRAM_WEBHOOK_SECRET "$secret"
chmod 600 "$ENV"

echo "Restarting web..."
docker compose up -d web >/dev/null 2>&1
for _ in $(seq 1 30); do
  curl -fs https://rugo.ruyalab.com/api/v1/health >/dev/null 2>&1 && break; sleep 2
done
# Without the secret the webhook must refuse; a 404 means web did not pick up the settings.
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$HOOK" -H 'content-type: application/json' -d '{}')
[ "$code" = "403" ] || { echo "The webhook answered $code (expected 403). Check: docker compose logs web --tail 50"; exit 1; }

curl -s "https://api.telegram.org/bot$token/setWebhook" \
  --data-urlencode "url=$HOOK" \
  --data-urlencode "secret_token=$secret" \
  --data-urlencode 'allowed_updates=["message"]' \
  --data-urlencode "drop_pending_updates=true" | grep -q '"ok":true' || { echo "Telegram refused setWebhook."; exit 1; }
curl -s "https://api.telegram.org/bot$token/setMyDescription" \
  --data-urlencode "description=Rugo sign-in. Open the Rugo app and choose Telegram to sign in." >/dev/null || true

info=$(curl -s "https://api.telegram.org/bot$token/getWebhookInfo")
echo "$info" | grep -q "\"url\":\"$HOOK\"" && echo "Done: @$name is ready for Rugo sign-in." || echo "Webhook not confirmed: $info"
