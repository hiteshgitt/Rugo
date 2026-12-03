import { z } from 'zod';
import { appRoute, json, readJson } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const maxDuration = 90;

/** Prices a checked shopping list across grocery stores and Rugo's price book. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().shoppingLists.compare(ctx, await readJson(request, z.unknown()))),
  );
