import { createCustomerVoiceTicket, type CallerPlace } from '@rugo/config';
import { AppError } from '@rugo/core';
import { z } from 'zod';
import { appRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

const text = z.string().trim().min(1).max(60);
/** Where the phone says the caller is: area, city, PIN code. Never coordinates. */
const body = z.strictObject({
  place: z
    .strictObject({
      area: text.optional(),
      city: text.optional(),
      pinCode: z
        .string()
        .regex(/^[1-9]\d{5}$/)
        .optional(),
    })
    .optional(),
});

/** A one-minute ticket for one "Talk to Rugo" call from the app, as the signed-in customer. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) => {
    const { voiceGateway, customerApp } = container();
    if (!voiceGateway) throw new AppError('UNAVAILABLE', 'Talking to Rugo in the app is not available yet');
    const { place } = await readJson(request, body);
    const me = await customerApp.me(ctx);
    const phone = me.phones.find((p) => p.verified)?.number;
    if (!phone) throw new AppError('FORBIDDEN', 'Sign in with your mobile number first');
    const ticket = createCustomerVoiceTicket(voiceGateway.secret, ctx.actor.id, phone, {
      name: me.displayName,
      pinCode: me.pinCode,
      language: me.preferredLanguage,
      recent: await customerApp.recentSummary(ctx),
      place: place && Object.keys(place).length ? (JSON.parse(JSON.stringify(place)) as CallerPlace) : null,
    });
    return json({ url: voiceGateway.url, ticket }, 201);
  });
