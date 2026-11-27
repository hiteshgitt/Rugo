import { appRoute, json } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';

export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ token }) => {
    await container().appAuth.signOut(token);
    return json({ signedOut: true });
  });
