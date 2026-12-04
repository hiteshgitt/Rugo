import { appPublicRoute, clientIp, json, readJson } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';
import { startSignInInput } from '@rugo/core';

export const dynamic = 'force-dynamic';

/** Sends a sign-in code to a mobile number. */
export const POST = (request: Request): Promise<Response> =>
  appPublicRoute(request, async () =>
    json(await container().appAuth.start(await readJson(request, startSignInInput), clientIp(request)), 201),
  );
