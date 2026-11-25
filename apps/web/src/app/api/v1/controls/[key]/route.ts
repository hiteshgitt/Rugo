import { CONTROL_KEYS, controlInput } from '@rugo/core';
import { z } from 'zod';
import { json, readJson, staffRoute } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const PUT = (request: Request, { params }: { params: Promise<{ key: string }> }): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const key = z.enum(CONTROL_KEYS).parse((await params).key);
    const input = await readJson(request, controlInput);
    const { result, replayed } = await container().controls.set(ctx, key, input, idempotencyKey);
    return json(result, 200, { 'Idempotent-Replayed': String(replayed) });
  });
