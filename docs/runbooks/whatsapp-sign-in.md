# WhatsApp sign-in (customer app, free)

Lets any Indian mobile number register in the app at no cost. Instead of Rugo sending a code, the app opens
WhatsApp with a message already typed (`Rugo sign-in code: ABCD-EFGH`) to Rugo's WhatsApp business number. The
person presses send. Meta posts the message to Rugo's webhook, which checks Meta's signature and that the message
came from the number being signed in. The app, which checks every few seconds, is then signed in.

- **Cost:** Meta charges only for messages a business sends. Messages people send to Rugo are free. The optional
  "go back to the app" reply is a service message: each business number gets 1,000 free a month, then Meta
  charges per message.
- **Order for numbers that are not test numbers:** WhatsApp when it is set up, otherwise Firebase
  (`firebase-sign-in.md`, paid SMS), otherwise "cannot be sent yet". Test numbers (`APP_TEST_PHONES`) keep their
  fixed code.
- **Security:** the code alone signs no one in, because the app knows it. Only the WhatsApp message from that
  same number does. Codes last 10 minutes and work once. Typing a WhatsApp code into the ordinary code box is
  refused.

## Set up (founder)

1. **A phone number for Rugo** that is not on WhatsApp or the WhatsApp Business app. A new SIM is simplest. It
   must be able to receive one SMS or call to verify. People will see this number, so keep it.
2. [Meta for Developers](https://developers.facebook.com): **Create app** → use case **Connect with customers
   through WhatsApp** (type Business), linked to Rugo's Meta Business portfolio (create one if asked).
3. **WhatsApp → API Setup**: **Add phone number**. Enter the display name `Rugo` and verify the number.
   Note the **Phone number ID**.
4. **WhatsApp → Configuration → Webhook**:
   - Callback URL: `https://rugo.ruyalab.com/api/v1/webhooks/whatsapp`
   - Verify token: a long random text (for example `openssl rand -hex 24`), also saved as `WHATSAPP_VERIFY_TOKEN`.
     Set it on the server first: Meta checks it when you press **Verify and save**.
   - Then **Manage** webhook fields → subscribe to **messages**.
5. **App settings → Basic**: copy the **App secret** (for `WHATSAPP_APP_SECRET`).
6. Switch the app to **Live** (App settings → publish). In development mode Meta delivers messages only from the
   app's own test users. Live mode needs a privacy policy URL.
7. Optional, for the reply message: in **Business settings → Users → System users**, add a system user, give it
   the WhatsApp account with `whatsapp_business_messaging`, and generate a token that does not expire
   (`WHATSAPP_ACCESS_TOKEN`).

## Switch on (developer)

Easiest: `ssh -t rugo-demo /opt/rugo/whatsapp-setup.sh` (asks for the values, keeps them on the server, restarts web
and checks the webhook). By hand: add to `/opt/rugo/app.env` (secrets: the founder pastes them on the server), then restart web
(`docker compose up -d web`):

```
WHATSAPP_NUMBER=91XXXXXXXXXX          # Rugo's WhatsApp number, digits with 91
WHATSAPP_APP_SECRET=...
WHATSAPP_VERIFY_TOKEN=...
# Optional reply:
WHATSAPP_ACCESS_TOKEN=...
WHATSAPP_PHONE_NUMBER_ID=...
```

Check:

- a test number still gets its fixed code;
- another number opens WhatsApp, sends the message, then sees the privacy notice and the app;
- the web log shows `whatsapp message` with outcome `proven`.

## If it does not work

- **App waits for ever:** the web log shows no `whatsapp message`.
  - Check the webhook is subscribed to **messages**.
  - Check the app is **Live**.
  - Check `WHATSAPP_APP_SECRET` (a wrong secret gives 403 to Meta).
- **Outcome `no-match`:** the message came from a different number than the one typed in the app, or the code
  expired (10 minutes). The optional reply tells the person.

## Before real customers

- The privacy notice must say that WhatsApp (Meta) carries the sign-in message.
- Remove `APP_TEST_PHONES` from the real deployment.
