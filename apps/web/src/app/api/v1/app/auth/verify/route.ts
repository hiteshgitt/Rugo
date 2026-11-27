import { verifySignInInput } from '@rugo/core';
import { appPublicRoute, json, readJson } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';

/** Checks the code. New numbers must accept the privacy notice (CONSENT_REQUIRED tells the app to ask). */
export const POST = (request: Request): Promise<Response> =>
  appPublicRoute(request, async () =>
    json(await container().appAuth.verify(await readJson(request, verifySignInInput))),
  );
