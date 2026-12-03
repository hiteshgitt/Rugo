import { z } from 'zod';
import { customerRoute, json, readJson } from '../../../../server/api';
import { container } from '../../../../server/container';

const input = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), items: z.unknown() });

/** A shop saves the prices it checked. The link token is the credential. */
export const POST = (request: Request): Promise<Response> =>
  customerRoute(request, async (requestId) => {
    const { token, items } = await readJson(request, input);
    return json(await container().prices.addShopList(token, { items }, requestId), 201);
  });
