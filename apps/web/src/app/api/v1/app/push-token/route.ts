import { pushTokenInput } from '@rugo/core';
import { appRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

/** The phone's push address for this sign-in ({ token: null } turns notifications off). */
export const PUT = (request: Request): Promise<Response> =>
  appRoute(request, async ({ token }) =>
    json(await container().appAuth.setPushToken(token, await readJson(request, pushTokenInput))),
  );
