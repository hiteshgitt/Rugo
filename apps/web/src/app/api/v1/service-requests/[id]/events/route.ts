import { z } from 'zod';
import { json, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };
const idOf = async ({ params }: Params) => z.uuid().parse((await params).id);

export const GET = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => json((await container().requests.get(ctx, await idOf(params))).events));
