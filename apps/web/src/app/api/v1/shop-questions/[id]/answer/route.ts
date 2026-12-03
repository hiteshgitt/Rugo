import { z } from 'zod';
import { json, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };

/** Staff record what a business said when they called it for a caller. */
export const POST = (request: Request, { params }: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const id = z.uuid().parse((await params).id);
    const { result, replayed } = await container().conversations.answerShopQuestion(
      ctx,
      id,
      await request.json().catch(() => null),
      idempotencyKey,
    );
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
