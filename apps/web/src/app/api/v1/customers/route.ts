import { createCustomerInput } from '@rugo/core';
import { json, readJson, staffRoute } from '../../../../server/api';
import { container } from '../../../../server/container';

export const POST = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const input = await readJson(request, createCustomerInput);
    const { result, replayed } = await container().customers.create(ctx, input, idempotencyKey);
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
