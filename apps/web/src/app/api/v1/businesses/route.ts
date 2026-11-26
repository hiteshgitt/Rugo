import { createBusinessInput } from '@rugo/core';
import { json, readJson, staffRoute } from '../../../../server/api';
import { container } from '../../../../server/container';

export const GET = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => json(await container().discovery.listBusinesses(ctx)));

export const POST = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const input = await readJson(request, createBusinessInput);
    const { result, replayed } = await container().discovery.createBusiness(ctx, input, idempotencyKey);
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
