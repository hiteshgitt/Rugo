# Rugo customer app (Expo)

Android first. Uses the same API as the phone line and staff console (`/api/v1/app`), so requests made by phone
appear here. See [decision 0006](../../docs/decisions/0006-customer-app.md).

## Try it on your phone (Expo Go)

```bash
cd apps/mobile
npm install
npx expo start --tunnel     # scan the QR code with Expo Go
```

The app talks to the demo, `https://rugo.ruyalab.com` (`extra.apiUrl` in `app.json`).

Sign in with the **test number 90000 00099** and the test code the founder was given. Real numbers are refused until
a code sender (Truecaller, then Firebase) is connected. Made-up data only.

## Screens

- Sign in: number → 6-digit code → privacy notice for a new number.
- My requests: status of every request, including ones made by phone.
- Request: details, visit time, and the options to choose from when quotes are ready.
- My details: name, city, PIN code, language; sign out.
- Talk to Rugo: live voice inside the app. A WebView opens `/talk` on the server; the page asks the app for a
  one-minute call ticket for the signed-in customer (the app's session token never enters the page). The call is
  recorded under the customer's verified number. Later this can move to expo-audio's native stream API.

## Checks

```bash
npx tsc --noEmit
npx expo-doctor
npx expo export --platform android   # proves the app bundles
```

This folder is outside the pnpm workspace (its own `npm install`), because React Native does not work well with
pnpm's isolated layout. Not yet built: in-app privacy requests, a real code sender.

Known: `npm audit` reports 3 moderate advisories in Expo's build tooling (minimatch via @expo/fingerprint), not
in app code; the suggested fix downgrades Expo, so they are accepted until Expo updates.
