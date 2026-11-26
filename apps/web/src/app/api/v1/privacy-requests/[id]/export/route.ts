import { z } from 'zod';
import { json, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

type Params = { params: Promise<{ id: string }> };
const idOf = async ({ params }: Params) => z.uuid().parse((await params).id);

/** POST, so that exporting personal data needs the origin check and never happens by following a link. */
export const POST = (request: Request, params: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => json(await container().privacy.export(ctx, await idOf(params))));
