import { json, staffRoute } from '../../../../../server/api';
import { newSessionRef, sendEvent, speak, voiceTest } from '../../../../../server/voice-test';

export const dynamic = 'force-dynamic';

/** Starts a test call: the caller hears the AI disclosure and consent question. */
export const POST = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    voiceTest(ctx);
    const ref = newSessionRef(ctx);
    const reply = await sendEvent(ctx, { type: 'started', sessionRef: ref, channel: 'phone' });
    return json({ ref, ...reply, audio: await speak(ctx, reply.say) }, 201);
  });
