/* eslint-disable @typescript-eslint/no-require-imports -- Expo loads the app config as CommonJS. */
const { existsSync } = require('node:fs');
const path = require('node:path');

/**
 * app.json, plus Firebase phone sign-in once the Firebase project's google-services.json is in this folder. Without
 * the file the Firebase plugins would fail the build, so the app builds as before and only test numbers sign in.
 * @param {{ config: import('expo/config').ExpoConfig }} context
 * @returns {import('expo/config').ExpoConfig}
 */
module.exports = ({ config }) => {
  if (!existsSync(path.join(__dirname, 'google-services.json'))) return config;
  return {
    ...config,
    android: { ...config.android, googleServicesFile: './google-services.json' },
    plugins: [...(config.plugins ?? []), '@react-native-firebase/app', '@react-native-firebase/auth'],
    extra: { ...config.extra, firebase: true },
  };
};
