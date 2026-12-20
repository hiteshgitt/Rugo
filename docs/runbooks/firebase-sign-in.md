# Firebase phone sign-in (customer app)

Lets any Indian mobile number register in the app, at a cost per SMS. WhatsApp sign-in (`whatsapp-sign-in.md`) is free and is used instead when both are set up. Firebase sends the SMS and checks the code on the phone; Rugo's
server then checks Firebase's signed proof of the number (`packages/adapters/src/firebase-token.ts`) and starts its
own session. Test numbers (`APP_TEST_PHONES`) keep their fixed code and never use Firebase.

Off until both halves are set up: the server needs `FIREBASE_PROJECT_ID`, and the app build needs
`apps/mobile/google-services.json`. With only the server half, other numbers are told to update the app.

## Cost

Phone sign-in needs Firebase's pay-as-you-go **Blaze** plan. Every SMS sent is billed, whether or not the code is
typed. Check Google's current price for India before launch (a vendor estimate was about US$0.07 a message). Set a
budget alert in Google Cloud billing.

## Set up (founder)

1. [Firebase console](https://console.firebase.google.com): **Add project** (e.g. `rugo-app`). Google Analytics is not
   needed. Note the **project ID** (shown under Project settings; also in the console URL).
2. Upgrade the project to **Blaze** and add a budget alert.
3. **Build → Authentication → Get started → Sign-in method → Phone**: enable.
4. **Authentication → Settings → SMS region policy**: **Allow** only **India**, so the bill cannot be run up with
   numbers abroad.
5. **Project settings → Your apps → Add app → Android**, package name `in.rugo.app`. Add both fingerprints of the
   key Expo signs the app with:
   - SHA-1 `14:EC:40:9A:D6:7D:0C:1A:04:6C:2B:F0:61:4C:E7:6C:54:95:DF:22`
   - SHA-256 `35:98:C4:60:39:4B:A8:55:49:5C:B6:6E:85:85:B7:0B:82:53:B6:81:62:C4:C5:99:3B:25:ED:61:B6:6B:76:42`

   (Read from the signed APK. When the app is on Google Play, also add the **app signing key** fingerprints from Play
   Console → Setup → App integrity, or Play Store installs cannot sign in.)

6. Download **google-services.json** and put it in `apps/mobile/`. It identifies the project and is not a secret;
   it is committed with the app.
7. Optional, for testing without SMS charges: **Authentication → Sign-in method → Phone → Phone numbers for
   testing**, e.g. `+91 98765 00001` with code `123456`.

## Switch on (developer)

1. Add `FIREBASE_PROJECT_ID=<project id>` to `/opt/rugo/app.env` on the server and restart web
   (`docker compose up -d web`).
2. Commit `apps/mobile/google-services.json` and build the app (`npx eas-cli@latest build -p android --profile preview`).
   `app.config.js` adds the Firebase plugins only when the file is there.
3. Check: a test number still gets its fixed code; another number gets an SMS from Firebase, then the privacy
   notice, then the app.

## Before real customers

- Remove `APP_TEST_PHONES` from the real deployment (Firebase's own test numbers are safer for reviews).
- The privacy notice must say that Google (Firebase) sends the sign-in SMS and processes the number for it.
