import { AppError } from '@rugo/core';
import { json, staffRoute } from '../../../../../../../server/api';
import { assertOwnSession, readWav, sendEvent, speak, voiceTest } from '../../../../../../../server/voice-test';

export const dynamic = 'force-dynamic';

/** One caller turn: speech to text, the normal conversation service, then text to speech. */
export const POST = (request: Request, { params }: { params: Promise<{ ref: string }> }): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    const { ref } = await params;
    assertOwnSession(ctx, ref);
    const { speech } = voiceTest(ctx);
    const wav = await readWav(request);
    const ms = { transcribe: 0, agent: 0, speak: 0 };
    let t = performance.now();
    let heard: string;
    try {
      heard = await speech.transcribe(wav, AbortSignal.timeout(20_000));
    } catch {
      throw new AppError('UNAVAILABLE', 'Speech recognition is unavailable; try again');
    }
    ms.transcribe = Math.round(performance.now() - t);
    if (!heard) return json({ heard, say: '', then: 'listen', audio: null, ms });
    t = performance.now();
    const reply = await sendEvent(ctx, { type: 'text', sessionRef: ref, text: heard.slice(0, 2000) });
    ms.agent = Math.round(performance.now() - t);
    t = performance.now();
    const audio = await speak(ctx, reply.say);
    ms.speak = Math.round(performance.now() - t);
    return json({ heard, ...reply, audio, ms });
  });
