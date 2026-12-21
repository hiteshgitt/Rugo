# Telegram sign-in (customer app, free)

Lets any Indian mobile number that uses Telegram register in the app, at no cost and with no business check.

1. The app opens Rugo's sign-in bot with a one-time link.
2. The bot shows Telegram's **Share my phone number** button.
3. Telegram sends the number of the person's own, Telegram-verified account.
4. Rugo signs them in if it is the number they typed in the app.

The app checks every few seconds and then shows the privacy notice for new numbers, as for the other ways in.

**How it fits with the other ways:**

- With WhatsApp also on, the app asks people to choose; see `whatsapp-sign-in.md`.
- Test numbers (`APP_TEST_PHONES`) keep their fixed code.

**Security:**

- Only the Telegram account that opened the link can prove that sign-in.
- A forwarded contact card (someone else's number) is refused. A shared contact carries the Telegram user id of
  the account the number belongs to, and it must be the sender's own.
- The link works once, for 10 minutes.
- The webhook accepts only requests carrying the secret given to Telegram's setWebhook.

It is a separate bot from the shop bot. The shop bot is read by polling, and a bot cannot have a webhook and
polling at once.

## Set up (founder)

1. In Telegram, open **@BotFather** → `/newbot`.
   - Name: `Rugo`.
   - Username: for example `RugoSignInBot` (it must end in `bot`).
   - Copy the **token** BotFather gives.
2. Optional, in @BotFather:
   - `/setuserpic` with the Rugo icon (`docs/brand/play-store-icon-512.png`);
   - `/setdescription` with "Sign in to the Rugo app".
3. On your computer, run:
   ```
   ssh -t rugo-demo /opt/rugo/telegram-setup.sh
   ```
   It asks for the token (hidden) and the username. It then:
   - makes a webhook secret;
   - saves all three settings to `app.env`;
   - restarts web;
   - registers the webhook with Telegram;
   - prints Telegram's confirmation.

Settings, if done by hand: `SIGNIN_TELEGRAM_BOT_TOKEN`, `SIGNIN_TELEGRAM_BOT_NAME`, `SIGNIN_TELEGRAM_WEBHOOK_SECRET`.
The webhook address is `https://rugo.ruyalab.com/api/v1/webhooks/telegram-sign-in`.

## Check

- In the app, type a number that is on Telegram, then choose Telegram.
- In the bot, tap **Start**, then **Share my phone number**, then go back to the app.
- The web log shows `telegram sign-in contact` with outcome `proven`.

The bot's other answers:

- **"different number"**: the Telegram account's number is not the one typed in the app.
- **"expired"**: the link is older than 10 minutes or was used already.

## Before real customers

- The privacy notice must say that Telegram carries the sign-in when people choose it.
- Remove `APP_TEST_PHONES` from the real deployment.
