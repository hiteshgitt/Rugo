import { z } from 'zod';
import { appRoute, json, readJson } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

/** Reads a shopping list photo, file or typed text into items for the customer to check. Nothing is kept. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().shoppingLists.read(ctx, await readJson(request, z.unknown(), 2_200_000))),
  );
