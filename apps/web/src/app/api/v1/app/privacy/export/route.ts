import { appRoute, json } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';

/** Everything Rugo holds about the signed-in customer, at once. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) => json(await container().privacy.exportForCustomer(ctx)));
