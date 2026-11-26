import { AppError, assertCan, type RequestContext } from '@rugo/core';
import { randomUUID } from 'node:crypto';
import { container } from './container';

/** A made-up caller number: the voice test never involves a real phone. */
const TEST_CALLER = '+919000000001';
const MAX_AUDIO_BYTES = 1_500_000;

export function voiceTest(ctx: RequestContext) {
  const v = container().voiceTest;
  if (!v) throw new AppError('NOT_FOUND', 'Not found');
  assertCan(ctx.actor, 'request:write');
  return v;
}

/** Session references start with the staff id, so a person can only drive their own test calls. */
export const newSessionRef = (ctx: RequestContext) => `${ctx.actor.id}.${randomUUID()}`;
export function assertOwnSession(ctx: RequestContext, ref: string): void {
  if (!ref.startsWith(`${ctx.actor.id}.`) || ref.length > 200) throw new AppError('NOT_FOUND', 'Not found');
}

export async function sendEvent(ctx: RequestContext, event: Record<string, unknown>) {
  const v = voiceTest(ctx);
  const body = JSON.stringify({
    eventId: randomUUID(),
    ...event,
    ...(event.type === 'ended' ? {} : { from: TEST_CALLER }),
  });
  const system: RequestContext = {
    actor: { type: 'system', id: `voice-test:${ctx.actor.id}` },
    requestId: ctx.requestId,
  };
  return v.conversations.handleEvent(system, v.channel, body, v.channel.sign(body));
}

export async function speak(ctx: RequestContext, text: string) {
  if (!text) return null;
  try {
    return await voiceTest(ctx).speech.speak(text, AbortSignal.timeout(20_000));
  } catch {
    // The words are still shown; a failed voice does not end the test.
    return null;
  }
}

export async function readWav(request: Request): Promise<Uint8Array> {
  if (request.headers.get('content-type')?.toLowerCase() !== 'audio/wav') {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Send audio/wav');
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_AUDIO_BYTES) {
      await reader.cancel();
      throw new AppError('PAYLOAD_TOO_LARGE', 'Recording is too long; keep it under about 40 seconds');
    }
    chunks.push(value);
  }
  const wav = Buffer.concat(chunks);
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new AppError('VALIDATION_FAILED', 'Recording is not a WAV file');
  }
  return wav;
}
