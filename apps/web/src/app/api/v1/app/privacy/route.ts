import { appRoute, json } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

export const GET = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) => json(await container().privacy.listForCustomer(ctx)));
