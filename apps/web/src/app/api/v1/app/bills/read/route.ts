import { z } from 'zod';
import { appRoute, json, readJson } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

/** Reads a bill photo for the customer to check. The photo is not kept. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().prices.readBill(ctx, await readJson(request, z.unknown(), 2_200_000))),
  );
