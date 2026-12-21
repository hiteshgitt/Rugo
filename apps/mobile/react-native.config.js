/* eslint-disable @typescript-eslint/no-require-imports -- React Native loads this config as CommonJS. */
const { existsSync } = require('node:fs');
const path = require('node:path');

// Firebase phone sign-in is off until the Firebase project's google-services.json is here (see app.config.js and
// docs/runbooks/firebase-sign-in.md). Until then its native code is left out of the app: it is unused, and
// firebase-auth 25 needs a newer Kotlin than this Expo SDK builds with.
const firebase = existsSync(path.join(__dirname, 'google-services.json'));
const off = { platforms: { android: null, ios: null } };

module.exports = {
  dependencies: firebase ? {} : { '@react-native-firebase/app': off, '@react-native-firebase/auth': off },
};
