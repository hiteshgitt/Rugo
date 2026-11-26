import { json, staffRoute } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const GET = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => json(await container().insights.metrics(ctx, 30)));
