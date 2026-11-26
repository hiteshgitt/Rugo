import { z } from 'zod';
import { json, readJson, staffRoute } from '../../../../../server/api';
import { container } from '../../../../../server/container';

const input = z.strictObject({ phone: z.string().max(32) });

/** POST keeps the number out of URLs and logs. */
export const POST = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx }) =>
    json(await container().customers.lookup(ctx, (await readJson(request, input)).phone)),
  );
