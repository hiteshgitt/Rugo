# 0006: Customer app (started 2026-11-27)

The founder decided to build a customer app alongside the pilot, phone-first still: a caller never needs the app.
This changes the Phase 0 exclusion of Android/iOS apps. A wallet stays excluded (see below).

## Scope of app v1

1. Sign in with mobile number and a one-time code.
2. My requests: status, provider, approve a quote.
3. My details: name, area, PIN code.
4. Talk to Rugo: in-app live voice through the voice gateway (no phone-line cost), and "Call Rugo".
5. Privacy: consents, download my data, delete my account.

Expo / React Native, Android first, in this repo as `apps/mobile`, using the same API and database, so a request
started by phone shows in the app and the other way round.

## Sign-in (built)

- Separate from staff sign-in: own tables (`customer_sign_in_codes`, `customer_sessions`), own routes under
  `/api/v1/app`, bearer tokens, no cookies. A staff session never works on app routes, and the reverse.
- Six-digit code, 5 minutes, 5 tries, 3 codes per number per 15 minutes. Codes stored as HMACs with a server secret;
  session tokens as SHA-256. Sessions last 30 days and can be revoked; erasure ends them and deletes codes.
- **Linking to calls:** a verified number signs into its account. An unverified number from a call links on first
  sign-in only when it is the only record and under 90 days old (numbers are reissued after deactivation; an older
  record may be someone else's). Otherwise a new account is created after the customer accepts the privacy notice,
  and an audit event flags the possible duplicate for an operator.
- **Sending codes:** not connected. Order agreed: Truecaller one-tap (free) → Truecaller missed-call → Firebase SMS
  (10 free a day) → later WhatsApp. Then passkeys or biometrics so customers rarely need a code. Until then only
  `APP_TEST_PHONES` (fixed `APP_TEST_CODE`, made-up data) and local development can sign in.

## Built since

- **Talk to Rugo** in the app (WebView to `/talk`, live voice gateway). Signed-in callers with account consent skip
  the spoken consent question (lawyer brief Q27); Rugo greets by name in the profile language; name and PIN code fill
  empty profile fields; the phone's area, city and PIN code (never coordinates) help confirm the address.
- **Recent calls** in the app: the customer's own app calls from the last 30 days and what Rugo noted, until an
  operator turns one into a request. Phone-line calls are never shown, since a number does not prove who called.
- **Privacy self-service:** "Download my data" answers an access request at once (the customer proved their number
  with a one-time code) and records it as completed; "Delete my account" opens an erasure request that staff complete
  through the usual checks, which also ends every app session.

- **Updates:** a feed of plain-language changes to the customer's own requests (received, finding providers,
  options ready, visit confirmed with time, done, cancelled), a bell with an unread count, and a banner when one
  arrives while home is open (checked every 30 s). Internal events are never shown. Real push notifications need
  a custom app build (Expo Go on Android no longer receives push) and Expo's push service; not built yet.

## Not in the app

- **No wallet or stored balance.** Likely an RBI prepaid payment instrument; needs a licensed partner and the
  lawyer's opinion (lawyer brief Q25). Payments stay on licensed providers' hosted pages.
- No reading out stored details to a caller on the strength of caller ID alone.
