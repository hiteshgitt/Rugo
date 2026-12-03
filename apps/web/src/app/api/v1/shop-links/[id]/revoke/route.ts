import { z } from 'zod';
import { json, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    await container().prices.revokeShopLink(ctx, z.uuid().parse((await params).id));
    return json({ revoked: true });
  });
