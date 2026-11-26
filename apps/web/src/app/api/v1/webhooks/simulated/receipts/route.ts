import { AppError } from '@rugo/core';
import { json, webhookRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const POST = (request: Request): Promise<Response> =>
  webhookRoute(request, async ({ ctx, body, signature }) => {
    const { messaging, simulated } = container();
    if (!simulated) throw new AppError('NOT_FOUND', 'Not found');
    await messaging.handleReceipt(ctx, body, signature);
    return json({ ok: true });
  });
