import { z } from 'zod';
import { json, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };
const idOf = async ({ params }: Params) => z.uuid().parse((await params).id);

export const POST = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const id = await idOf(params);
    const { result, replayed } = await container().privacy.complete(ctx, id, idempotencyKey);
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
