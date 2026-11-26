import { purchaseApprovalInput } from '@rugo/core';
import { z } from 'zod';
import { json, readJson, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };
const idOf = async ({ params }: Params) => z.uuid().parse((await params).id);

export const POST = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const id = await idOf(params);
    const input = await readJson(request, purchaseApprovalInput);
    const { result, replayed } = await container().fulfilment.recordPurchaseApproval(ctx, id, input, idempotencyKey);
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
