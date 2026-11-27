import { appRoute, json } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';

/** Asks Rugo to delete the account. Rugo's team completes it once nothing is still in progress. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) => json(await container().privacy.requestErasureByCustomer(ctx), 201));
