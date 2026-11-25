import { createRequestInput } from '@rugo/core';
import { z } from 'zod';
import { json, readJson, staffRoute } from '../../../../server/api';
import { container } from '../../../../server/container';

const openFilter = z.enum(['true', 'false']).default('true');

export const GET = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    const open = openFilter.parse(new URL(request.url).searchParams.get('open') ?? undefined);
    return json(await container().requests.list(ctx, { open: open === 'true' }));
  });

export const POST = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const input = await readJson(request, createRequestInput);
    const { result, replayed } = await container().requests.create(ctx, input, idempotencyKey);
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
