import { appRoute, json } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

/** The signed-in customer's own request updates, newest first. */
export const GET = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) => json(await container().customerApp.myUpdates(ctx)));
