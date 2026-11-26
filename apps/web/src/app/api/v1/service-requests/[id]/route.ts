import { updateRequirementsInput } from '@rugo/core';
import { z } from 'zod';
import { json, readJson, staffRoute } from '../../../../../server/api';
import { container } from '../../../../../server/container';

type Params = { params: Promise<{ id: string }> };
const idOf = async ({ params }: Params) => z.uuid().parse((await params).id);

export const GET = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => json(await container().requests.get(ctx, await idOf(params))));

export const PATCH = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const id = await idOf(params);
    const input = await readJson(request, updateRequirementsInput);
    const { result, replayed } = await container().requests.updateRequirements(ctx, id, input, idempotencyKey);
    return json(result, 200, { 'Idempotent-Replayed': String(replayed) });
  });
