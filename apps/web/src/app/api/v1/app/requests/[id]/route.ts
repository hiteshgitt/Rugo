import { z } from 'zod';
import { appRoute, json } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Params): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().customerApp.myRequest(ctx, z.uuid().parse((await params).id))),
  );
