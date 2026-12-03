import { appRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';
import { z } from 'zod';

/** Prices from a bill the customer checked: items, prices, shop, area, PIN code and date only. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().prices.addBill(ctx, await readJson(request, z.unknown())), 201),
  );
