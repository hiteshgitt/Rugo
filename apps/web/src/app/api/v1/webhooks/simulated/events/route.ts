import { AppError } from '@rugo/core';
import { json, webhookRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const POST = (request: Request): Promise<Response> =>
  webhookRoute(request, async ({ ctx, body, signature }) => {
    const { conversations, simulated } = container();
    if (!simulated) throw new AppError('NOT_FOUND', 'Not found');
    const reply = await conversations.handleEvent(ctx, simulated.channel, body, signature);
    return json(reply);
  });
