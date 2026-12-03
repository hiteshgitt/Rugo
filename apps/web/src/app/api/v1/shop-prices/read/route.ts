import { z } from 'zod';
import { customerRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

const input = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), source: z.unknown() });

/** Reads a shop's rate card photo or typed list for the shop to check. Nothing is saved. */
export const POST = (request: Request): Promise<Response> =>
  customerRoute(request, async () => {
    const { token, source } = await readJson(request, input, 2_200_000);
    return json(await container().prices.readShopList(token, source));
  });
