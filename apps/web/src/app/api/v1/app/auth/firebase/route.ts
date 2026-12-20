import { firebaseSignInInput } from '@rugo/core';
import { appPublicRoute, json, readJson } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';

/**
 * Signs in with a Firebase phone sign-in token: Firebase sent the SMS and checked the code in the app. New numbers
 * must accept the privacy notice (CONSENT_REQUIRED tells the app to ask).
 */
export const POST = (request: Request): Promise<Response> =>
  appPublicRoute(request, async () =>
    json(await container().appAuth.signInWithFirebase(await readJson(request, firebaseSignInInput))),
  );
