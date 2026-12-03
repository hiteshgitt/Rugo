import { json, staffRoute } from '../../../../server/api';
import { container } from '../../../../server/container';

/** Staff make a private price link for one shop. The link is shown once. */
export const POST = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    const { link, token } = await container().prices.createShopLink(ctx, await request.json().catch(() => null));
    return json({ id: link.id, url: new URL(`/p/${token}`, container().env.APP_URL).toString() }, 201);
  });
