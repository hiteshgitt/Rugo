import { z } from 'zod';
import { appRoute, json, readJson } from '../../../../../../../server/api';
import { container } from '../../../../../../../server/container';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };
const body = z.strictObject({ quoteId: z.uuid(), quoteHash: z.string().regex(/^[a-f0-9]{64}$/) });

/** Approves one quote. Send an Idempotency-Key so a repeated tap cannot approve twice. */
export const POST = (request: Request, { params }: Params): Promise<Response> =>
  appRoute(request, async ({ ctx }) => {
    const id = z.uuid().parse((await params).id);
    const input = await readJson(request, body);
    const { result } = await container().fulfilment.approveForCustomer(
      ctx,
      id,
      input,
      request.headers.get('idempotency-key'),
    );
    return json(result, 201);
  });
