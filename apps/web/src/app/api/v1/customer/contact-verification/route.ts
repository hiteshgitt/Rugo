import { z } from 'zod';
import { customerRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

const input = z.strictObject({ token: z.string().max(100) });

export const POST = (request: Request): Promise<Response> =>
  customerRoute(request, async (requestId) =>
    json(await container().messaging.confirmContact((await readJson(request, input)).token, requestId)),
  );
