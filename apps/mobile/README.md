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

## Checks

```bash
npx tsc --noEmit
npx expo-doctor
npx expo export --platform android   # proves the app bundles
```

This folder is outside the pnpm workspace (its own `npm install`), because React Native does not work well with
pnpm's isolated layout. Not yet built: in-app "Talk to Rugo" voice, in-app privacy requests, a real code sender.
