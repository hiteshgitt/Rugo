import { customerId } from '@rugo/core';
import { json, staffRoute } from '../../../../../server/api';
import { container } from '../../../../../server/container';

type Params = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx }) =>
    json(await container().customers.get(ctx, customerId.parse((await params).id))),
  );
