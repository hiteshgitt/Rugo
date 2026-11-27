import { createVoiceTicket } from '@rugo/config';
import { AppError, assertCan } from '@rugo/core';
import { json, staffRoute } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

/** A one-minute ticket for opening one live test call on the voice gateway. */
export const POST = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    const gateway = container().voiceGateway;
    if (!gateway) throw new AppError('NOT_FOUND', 'Not found');
    assertCan(ctx.actor, 'request:write');
    return json({ url: gateway.url, ticket: createVoiceTicket(gateway.secret, ctx.actor.id) }, 201);
  });
