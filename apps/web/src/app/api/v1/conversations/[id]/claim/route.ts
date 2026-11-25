import { z } from 'zod';
import { json, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };
const idOf = async ({ params }: Params) => z.uuid().parse((await params).id);

export const POST = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const { result, replayed } = await container().conversations.claim(ctx, await idOf(params), idempotencyKey);
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
