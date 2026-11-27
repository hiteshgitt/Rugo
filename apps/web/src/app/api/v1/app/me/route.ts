import { appRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';
import { updateProfileInput } from '@rugo/core';

export const dynamic = 'force-dynamic';

/** The signed-in customer's own profile. */
export const GET = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) => json(await container().customerApp.me(ctx)));

/** Name, language, city and PIN code. Numbers change only by signing in with them. */
export const PATCH = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().customerApp.updateMe(ctx, await readJson(request, updateProfileInput))),
  );
