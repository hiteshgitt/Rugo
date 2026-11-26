import { z } from 'zod';
import { json, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };
const idOf = async ({ params }: Params) => z.uuid().parse((await params).id);

export const POST = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    const { token, expiresAt } = await container().fulfilment.createApprovalLink(ctx, await idOf(params));
    return json({ url: new URL(`/a/${token}`, container().env.APP_URL).toString(), expiresAt }, 201);
  });
