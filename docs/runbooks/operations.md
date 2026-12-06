# Operations runbook

Check **Staff > Operations** at the start and end of support hours. Alerts are shown there and logged, and sent to
your phone once alerts are set up (below).

## Alerts on your phone (free)

The worker checks health every minute. With Telegram set up it sends each alert once when it starts, again while it
lasts (urgent every 2 hours, warnings every 12), and once when it clears. A failed background task is sent at most once
an hour, by name only; details stay in the logs. Messages carry counts, never customer details.

1. In Telegram, message **@BotFather**, send `/newbot`, and keep the token it gives you.
2. Send any message to your new bot, then open `https://api.telegram.org/bot<token>/getUpdates` in a browser and copy
   `"chat":{"id":...}`. For a team, add the bot to a group and use the group's id (it starts with `-`).
3. The worker cannot report that it, the database or the server has stopped. For that, create a free check at
   [healthchecks.io](https://healthchecks.io) (period 1 minute, grace 5 minutes), connect it to Telegram or email, and
   copy its ping URL. For the website itself, a free [UptimeRobot](https://uptimerobot.com) monitor on the app's address
   does the same.
4. On the server, add to `/opt/rugo/app.env` and restart (`./setup.sh <version>`):

   ```
   ALERT_TELEGRAM_BOT_TOKEN=...
   ALERT_TELEGRAM_CHAT_ID=...
   HEALTHCHECK_PING_URL=https://hc-ping.com/...
   ```

A failed nightly backup is sent to the same chat. Telegram and Healthchecks.io are outside India: they only ever get
alert text like "2 message(s) queued over 15 minutes".

## Stop something quickly

An administrator opens Operations and turns a switch off with a reason reference. It takes effect on the next action.

| Problem                                     | Switch                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| Too many requests, or no operator available | Intake                                                                 |
| Provider complaint, or calling-rule concern | Provider contact (telling a provider about a cancellation still works) |
| Wrong prices or terms reaching customers    | Purchase approval                                                      |
| Wrong or unwanted messages                  | Messaging (queued ones stop too)                                       |
| Assistant behaving badly                    | Voice agent (callers go to a person)                                   |

If the console is unavailable: `update platform_controls set enabled = false where key = '...';` and record who did it and why.

## Alerts

| Alert                                  | Do this                                                                                                                                                                                      |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Safety case                            | Contact the customer first. If there is danger, tell them to call 112. Then handle the case.                                                                                                 |
| Worker not running                     | Start the worker. Events wait safely in the outbox.                                                                                                                                          |
| Failed jobs                            | Find the cause in the logs by event id before retrying.                                                                                                                                      |
| Provider not told about a cancellation | Call the provider, record a cancellation contact, then confirm.                                                                                                                              |
| Caller waiting                         | Take over the conversation.                                                                                                                                                                  |
| Follow-up due                          | Ask the customer for the outcome. Never mark complete without their confirmation.                                                                                                            |
| Caller question to a business          | Staff > Shop questions: call the business (e.g. a hotel's rate tonight) and record the answer; it appears in the caller's app. Sent again whenever another arrives; urgent after 30 minutes. |

## Pilot readiness and the weekly summary

**Staff > Operations > Pilot readiness** lists what must be in place before real customers: settings it checks
itself (test numbers off, worker running, alerts, health ping, last night's backup, shop bot, phone notifications,
Places and Gemini keys) and items only a person can confirm (Gemini paid plan, a restore tested, the Android app
built, translations checked, the lawyer's answers, where data is hosted). An admin presses **Mark as done**; their
name and the date are kept. Everything should be ticked before the first real customer.

Every Monday from 9:00 the alerts bot sends last week's numbers (calls, questions, who answered, helpful share,
businesses marked wrong more than once). It needs the alerts bot set up; it is sent once a week.

## Shop inbox (businesses answer for free)

On a question in **Staff > Shop questions**, after you have spoken to the business, press **Invite this business to
answer in Rugo**. You get its private link once: share it on WhatsApp from your phone. From then on, customer
questions about that business appear on its page; it answers there and the customer gets the answer straight away
(prices go into the price book). The question still shows here, so call if the business is slow.

Pick the shop's language (Marathi, Hindi or English) when you invite it: its page, the WhatsApp invitation and its
Telegram messages use it, and the shop can switch on its page. The translations are drafts for a native speaker to
check before the pilot.

Shops can press **Get new questions on Telegram** on their page to be messaged by Rugo's shop bot (free). To switch it
on, create a second bot with @BotFather (e.g. RugoShopsBot; not the alerts bot) and add to `/opt/rugo/app.env`:

```
SHOP_TELEGRAM_BOT_TOKEN=...
SHOP_TELEGRAM_BOT_NAME=RugoShopsBot
```

The message names the shop and the question only: never the customer or the shop's link. A shop sends /stop to end it.
Turn a link off in Staff > Prices if it is misused.

## Phone notifications (app)

The worker tells customers' phones about their updates (a business answered, a request moved, a visit confirmed),
in their language, through Expo's free push service. The notification names what happened ("Hotel Sunrise answered"),
never the answer, a price or an address: it shows on a locked screen. Each update goes once per signed-in phone;
signing out stops them. Turn it off with `PUSH_ENABLED=false` in `/opt/rugo/app.env`.

The app needs a one-time setup before phones can receive them (free):

1. `cd apps/mobile && npx eas-cli login` (a free expo.dev account), then `npx eas-cli init`. This writes the project
   id into `app.json`; commit it.
2. Android: create a free Firebase project, add an Android app with package `in.rugo.app`, then upload its FCM V1
   service-account key with `npx eas-cli credentials` (Android > Push notifications). iPhone needs a paid Apple
   developer account; leave it for later.
3. Build an installable app: `npx eas-cli build -p android --profile preview`. Expo Go cannot receive push
   notifications on Android.
4. Optional: in expo.dev turn on **Enhanced security for push notifications**, and put its access token in
   `EXPO_ACCESS_TOKEN` in `app.env`.

The app asks once, after sign-in. Someone who says no still has everything on the Updates screen.

## Rugo's AI phoning businesses

When a caller asks Rugo to check with a business, the question appears in **Staff > Shop questions**. Rugo's AI can
phone the business, say it is Rugo's AI calling for a customer, ask the question and note the answer. Its answer is
filled into the form there; **check it and send it** (or correct it). The customer sees nothing until you send.

- Real calls need a phone line that can dial out (Exotel, not connected yet) and the lawyer's answer to Q31.
- **Test now**: "Test: Rugo's AI calls (you play the business)" on a question. Use headphones, say "Hello" as the
  business would, and answer. Nothing is dialled; the result is marked as a staff test.
- Rules (in the code, not the model): 9:30–20:30, one call a day per business, two tries per question, never again
  once a business says not to call. A test never counts and never blocks a business.
- No recording or transcript is kept: only the answer.

## Security or privacy incident

1. Contain: use switches; `pnpm staff:manage <email> disable` for a compromised account; rotate exposed secrets. Changing `AUTH_SECRET` signs everyone out and makes MFA enrolments unreadable, so reset MFA afterwards.
2. Preserve: keep logs and take a backup. Audit records cannot be edited.
3. Assess: what data, whose, since when.
4. Get legal advice on notifying people and the authority. Deadlines may apply and have not been confirmed.
5. Record the cause and the fix.

## Privacy requests

1. Check identity by more than a matching number, and record the reference.
2. Open the request from the customer's request page. A supervisor completes it.
3. Deletion needs open requests, bookings and cases closed first. It cannot be undone.
4. Deletion does **not** reach backups, the opt-out list (kept so opt-outs stay honoured) or records that hold ids only. After restoring a backup, repeat deletions made since it was taken.
5. The legal response time is unconfirmed. The alert starts at 7 days.

## Provider or platform outage

Turn off the affected switch, tell waiting customers honestly, and continue by phone with notes. Never retry a payment whose status is unknown.

## Release

1. All checks and CI pass. 2. Back up. 3. Run migrations (only additive ones so far). 4. Deploy web, then worker. 5. Check `/api/v1/health` and Operations. 6. To roll back, redeploy the previous version. Do not reverse migrations.
