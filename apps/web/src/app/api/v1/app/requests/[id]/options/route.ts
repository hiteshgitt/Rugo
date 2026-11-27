import { z } from 'zod';
import { appRoute, json } from '../../../../../../../server/api';
import { container } from '../../../../../../../server/container';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

/** Current quotes for the customer's own request. */
export const GET = (request: Request, { params }: Params): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().fulfilment.optionsForCustomer(ctx, z.uuid().parse((await params).id))),
  );
