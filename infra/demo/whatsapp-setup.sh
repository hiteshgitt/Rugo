#!/usr/bin/env bash
# Adds WhatsApp sign-in settings to /opt/rugo/app.env, restarts web and checks the webhook.
# Run on the demo server: /opt/rugo/whatsapp-setup.sh   (secrets are typed here and never leave the server)
set -euo pipefail
cd /opt/rugo
ENV=app.env

current() { grep -E "^$1=" "$ENV" | tail -1 | cut -d= -f2- || true; }

token=$(current WHATSAPP_VERIFY_TOKEN)
if [ -z "$token" ]; then token=$(openssl rand -hex 24); fi
echo
echo "1) In Meta: WhatsApp > Configuration > Webhook, enter:"
echo "   Callback URL:  https://rugo.ruyalab.com/api/v1/webhooks/whatsapp"
echo "   Verify token:  $token"
echo "   (Press 'Verify and save' only AFTER this script has finished.)"
echo

read -rp "Rugo's WhatsApp number, digits with 91 (e.g. 919812345678): " number
[[ "$number" =~ ^91[6-9][0-9]{9}$ ]] || { echo "That is not 91 followed by a 10-digit mobile number."; exit 1; }
read -rsp "Meta App secret (App settings > Basic; hidden): " secret; echo
[ ${#secret} -ge 16 ] || { echo "The app secret looks too short."; exit 1; }
read -rp "Optional, for replies - Phone number ID (Enter to skip): " pnid
access=""
if [ -n "$pnid" ]; then
  [[ "$pnid" =~ ^[0-9]{5,20}$ ]] || { echo "The phone number ID is digits only."; exit 1; }
  read -rsp "Permanent access token (hidden): " access; echo
  [ ${#access} -ge 20 ] || { echo "The access token looks too short."; exit 1; }
fi

cp -p "$ENV" "$ENV.bak-$(date -u +%Y%m%dT%H%M%SZ)"
set_var() {
  local tmp; tmp=$(mktemp)
  grep -vE "^$1=" "$ENV" > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  cat "$tmp" > "$ENV"; rm -f "$tmp"
}
set_var WHATSAPP_NUMBER "$number"
set_var WHATSAPP_APP_SECRET "$secret"
set_var WHATSAPP_VERIFY_TOKEN "$token"
if [ -n "$pnid" ]; then
  set_var WHATSAPP_PHONE_NUMBER_ID "$pnid"
  set_var WHATSAPP_ACCESS_TOKEN "$access"
fi
chmod 600 "$ENV"

echo "Restarting web..."
docker compose up -d web >/dev/null 2>&1
for _ in $(seq 1 30); do
  curl -fs https://rugo.ruyalab.com/api/v1/health >/dev/null 2>&1 && break; sleep 2
done
answer=$(curl -s "https://rugo.ruyalab.com/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=$token&hub.challenge=rugo-ok")
if [ "$answer" = "rugo-ok" ]; then
  echo "Done. The webhook answers. Now press 'Verify and save' in Meta, and subscribe to 'messages'."
else
  echo "Settings saved, but the webhook did not answer as expected: $answer"
  echo "Check: docker compose logs web --tail 50"
fi
