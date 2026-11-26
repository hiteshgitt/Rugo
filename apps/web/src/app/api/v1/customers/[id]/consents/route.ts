import { consentInput, customerId } from '@rugo/core';
import { json, readJson, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx }) =>
    json(await container().customers.listConsents(ctx, customerId.parse((await params).id))),
  );

export const POST = (request: Request, { params }: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx, idempotencyKey }) => {
    const id = customerId.parse((await params).id);
    const input = await readJson(request, consentInput);
    const { result, replayed } = await container().customers.recordConsent(ctx, id, input, idempotencyKey);
    return json(result, 201, { 'Idempotent-Replayed': String(replayed) });
  });
