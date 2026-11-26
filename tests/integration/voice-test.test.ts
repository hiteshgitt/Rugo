import { createConversationService, SCRIPT, type IntakeAgent, type StaffRole } from '@rugo/core';
import { createUnitOfWork, schema } from '@rugo/db';
import { hashPassword } from 'better-auth/crypto';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as start } from '../../apps/web/src/app/api/v1/voice-test/sessions/route';
import { POST as turn } from '../../apps/web/src/app/api/v1/voice-test/sessions/[ref]/turns/route';
import { POST as end } from '../../apps/web/src/app/api/v1/voice-test/sessions/[ref]/end/route';
import { POST as liveTicket } from '../../apps/web/src/app/api/v1/voice-test/live-ticket/route';
import { verifyVoiceTicket } from '@rugo/config';
import { container } from '../../apps/web/src/server/container';
import { totp } from '../support/totp';

// Must be set before the container is first built. Speech and agent are replaced below: no call reaches Gemini.
process.env.VOICE_TEST_ENABLED = 'true';
process.env.GEMINI_API_KEY = 'test-only-key-not-used-0000';
process.env.VOICE_GATEWAY_SECRET = 'test-only-gateway-secret-0000000000';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'integration-password-1';
const { db, pool, auth } = container();
const heard: string[] = [];
const voice = container().voiceTest;
if (!voice) throw new Error('voice test should be enabled');
const agent: IntakeAgent = { next: async () => ({ action: 'say', text: 'Which area are you in?' }) };
Object.assign(voice, {
  speech: {
    transcribe: async () => heard.shift() ?? '',
    speak: async (text: string) => ({ mimeType: 'audio/wav', base64: Buffer.from(text).toString('base64') }),
  },
  conversations: createConversationService(createUnitOfWork(db), agent),
});

const cookiesOf = (r: Response) =>
  r.headers
    .getSetCookie()
    .filter((c) => !/max-age=0/i.test(c))
    .map((c) => c.split(';')[0])
    .join('; ');
const authCall = (path: string, body: unknown, cookie = '') =>
  auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );
async function staff(role: StaffRole): Promise<{ id: string; cookie: string }> {
  const id = randomUUID();
  const email = `${id}@example.test`;
  await db.insert(schema.staffUsers).values({ id, email, role, name: 'Voice Tester' });
  await db
    .insert(schema.staffAccounts)
    .values({ userId: id, accountId: id, providerId: 'credential', password: await hashPassword(PASSWORD) });
  const cookie = cookiesOf(await authCall('/sign-in/email', { email, password: PASSWORD }));
  const { totpURI } = (await (await authCall('/two-factor/enable', { password: PASSWORD }, cookie)).json()) as {
    totpURI: string;
  };
  const secret = new URL(totpURI).searchParams.get('secret') ?? '';
  return { id, cookie: cookiesOf(await authCall('/two-factor/verify-totp', { code: totp(secret) }, cookie)) };
}

/** A tiny valid WAV: header plus a few silent samples. */
function wav(samples = 160): Uint8Array<ArrayBuffer> {
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples * 2, 40);
  return new Uint8Array(b);
}
const req = (cookie: string, body: BodyInit = '{}', type = 'application/json') =>
  new Request(`${ORIGIN}/api/v1/voice-test`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': type, ...(cookie ? { cookie } : {}) },
    body,
  });
const at = (ref: string) => ({ params: Promise.resolve({ ref }) });
type Data = { data: { ref: string; say: string; then: string; heard?: string; audio: { base64: string } | null } };
const data = async (r: Response) => ((await r.json()) as Data).data;
const errorCode = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;

let operator: { id: string; cookie: string };
let other: { id: string; cookie: string };
let reviewer: { id: string; cookie: string };
beforeAll(async () => {
  [operator, other, reviewer] = await Promise.all([staff('operator'), staff('operator'), staff('reviewer')]);
});
afterAll(() => pool.end());

describe('staff voice test', () => {
  it('runs a test call through the normal conversation rules', async () => {
    const started = await start(req(operator.cookie));
    expect(started.status).toBe(201);
    const s = await data(started);
    expect(s.ref.startsWith(`${operator.id}.`)).toBe(true);
    expect(s.say).toBe(SCRIPT.opening);
    expect(Buffer.from(s.audio?.base64 ?? '', 'base64').toString()).toBe(SCRIPT.opening);

    heard.push('yes');
    const consent = await data(await turn(req(operator.cookie, wav(), 'audio/wav'), at(s.ref)));
    expect(consent).toMatchObject({ heard: 'yes', say: SCRIPT.start, then: 'listen' });

    heard.push('my split AC is not cooling');
    expect(await data(await turn(req(operator.cookie, wav(), 'audio/wav'), at(s.ref)))).toMatchObject({
      say: 'Which area are you in?',
    });

    heard.push('there is smoke coming out');
    expect(await data(await turn(req(operator.cookie, wav(), 'audio/wav'), at(s.ref)))).toMatchObject({
      say: SCRIPT.danger,
      then: 'transfer',
    });
    expect((await end(req(operator.cookie), at(s.ref))).status).toBe(200);
  });

  it('says nothing when nothing was heard', async () => {
    const s = await data(await start(req(operator.cookie)));
    expect(await data(await turn(req(operator.cookie, wav(), 'audio/wav'), at(s.ref)))).toMatchObject({
      heard: '',
      say: '',
      then: 'listen',
    });
  });

  it('keeps each test call to the person who started it', async () => {
    const s = await data(await start(req(operator.cookie)));
    expect(await errorCode(await turn(req(other.cookie, wav(), 'audio/wav'), at(s.ref)))).toBe('NOT_FOUND');
    expect(await errorCode(await end(req(other.cookie), at(s.ref)))).toBe('NOT_FOUND');
  });

  it('requires a signed-in member of staff who may write', async () => {
    expect((await start(req(''))).status).toBe(401);
    expect(await errorCode(await start(req(reviewer.cookie)))).toBe('FORBIDDEN');
  });

  it('accepts only WAV recordings of a sensible size', async () => {
    const s = await data(await start(req(operator.cookie)));
    expect(await errorCode(await turn(req(operator.cookie, wav(), 'audio/webm'), at(s.ref)))).toBe(
      'UNSUPPORTED_MEDIA_TYPE',
    );
    expect(await errorCode(await turn(req(operator.cookie, 'not audio', 'audio/wav'), at(s.ref)))).toBe(
      'VALIDATION_FAILED',
    );
    expect(await errorCode(await turn(req(operator.cookie, wav(800_000), 'audio/wav'), at(s.ref)))).toBe(
      'PAYLOAD_TOO_LARGE',
    );
  });

  it('issues a one-minute live call ticket naming the member of staff', async () => {
    const r = await liveTicket(req(operator.cookie));
    expect(r.status).toBe(201);
    const { url, ticket } = ((await r.json()) as { data: { url: string; ticket: string } }).data;
    expect(url).toBe('ws://localhost:3000/live');
    expect(verifyVoiceTicket('test-only-gateway-secret-0000000000', ticket)).toBe(operator.id);
    expect(await errorCode(await liveTicket(req(reviewer.cookie)))).toBe('FORBIDDEN');
    expect((await liveTicket(req(''))).status).toBe(401);
  });

  it('does not exist when switched off', async () => {
    const saved = container().voiceTest;
    Object.assign(container(), { voiceTest: null });
    try {
      expect(await errorCode(await start(req(operator.cookie)))).toBe('NOT_FOUND');
    } finally {
      Object.assign(container(), { voiceTest: saved });
    }
  });
});
