import { whatsappCheckInput } from '@rugo/core';
import { appPublicRoute, json, readJson } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';

/**
 * The app asks whether its WhatsApp message has reached Rugo: { status: 'waiting' } until then, then a session.
 * New numbers must accept the privacy notice (CONSENT_REQUIRED tells the app to ask).
 */
export const POST = (request: Request): Promise<Response> =>
  appPublicRoute(request, async () =>
    json(await container().appAuth.checkWhatsApp(await readJson(request, whatsappCheckInput))),
  );
