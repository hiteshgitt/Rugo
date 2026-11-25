import { z } from 'zod';
import { json, readJson, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };
const idOf = async ({ params }: Params) => z.uuid().parse((await params).id);

export const POST = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const id = await idOf(params);
    const { requestId } = await readJson(request, z.strictObject({ requestId: z.uuid() }));
    const { result, replayed } = await container().conversations.linkRequest(ctx, id, requestId, idempotencyKey);
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
