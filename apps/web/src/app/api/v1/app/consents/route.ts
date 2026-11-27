import { appConsentInput } from '@rugo/core';
import { appRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

/** Give or withdraw consent to provider contact or messages, from the app. */
export const PUT = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().customerApp.setConsent(ctx, await readJson(request, appConsentInput))),
  );
