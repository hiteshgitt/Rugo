import { createCustomerVoiceTicket } from '@rugo/config';
import { AppError } from '@rugo/core';
import { appRoute, json } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

/** A one-minute ticket for one "Talk to Rugo" call from the app, as the signed-in customer. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) => {
    const { voiceGateway, customerApp } = container();
    if (!voiceGateway) throw new AppError('UNAVAILABLE', 'Talking to Rugo in the app is not available yet');
    const me = await customerApp.me(ctx);
    const phone = me.phones.find((p) => p.verified)?.number;
    if (!phone) throw new AppError('FORBIDDEN', 'Sign in with your mobile number first');
    const ticket = createCustomerVoiceTicket(voiceGateway.secret, ctx.actor.id, phone, me.displayName);
    return json({ url: voiceGateway.url, ticket }, 201);
  });
