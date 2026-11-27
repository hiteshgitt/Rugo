import { appRoute, json } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

/** The customer's own recent app calls and what Rugo noted. */
export const GET = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) => json(await container().customerApp.myCalls(ctx)));
