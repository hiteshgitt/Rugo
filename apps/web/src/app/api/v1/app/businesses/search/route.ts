import { businessSearchInput } from '@rugo/core';
import { appRoute, json, readJson } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';

/** Find a business to ask (Google Places), near the customer when the app sends a rough position. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().typedQuestions.findBusinesses(ctx, await readJson(request, businessSearchInput))),
  );
