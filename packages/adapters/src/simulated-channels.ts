import type { ChannelProvider, Draft, IntakeAgent, MessageProvider } from '@rugo/core';
import { createHmac, timingSafeEqual } from 'node:crypto';

const signer = (secret: string) => (body: string) => createHmac('sha256', secret).update(body).digest('hex');
function verified(sign: (body: string) => string, body: string, signature: string): unknown {
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return JSON.parse(body);
}

/** Events the server signs itself, such as the staff voice test. Connects to no telephone network. */
export function createSignedChannel(name: string, secret: string): ChannelProvider & { sign(body: string): string } {
  const sign = signer(secret);
  return { name, sign, verifyEvent: (body, signature) => verified(sign, body, signature) };
}

/** Accepts signed local events. Connects to no telephone network. */
export function createSimulatedChannel(
  allowed: boolean,
  secret: string,
): ChannelProvider & { sign(body: string): string } {
  if (!allowed) throw new Error('Simulated channels are disabled in this environment');
  return createSignedChannel('simulated', secret);
}

/** Sends nothing. `onSend` lets tests and local development see the text. */
export function createSimulatedMessages(
  allowed: boolean,
  secret: string,
  onSend: (message: { messageId: string; to: string; text: string }) => void = () => undefined,
): MessageProvider & { sign(body: string): string } {
  if (!allowed) throw new Error('Simulated messages are disabled in this environment');
  const sign = signer(secret);
  return {
    name: 'simulated',
    simulated: true,
    sign,
    send: async (message) => {
      onSend(message);
      return { providerRef: `sim_${message.messageId}` };
    },
    verifyReceipt: (body, signature) =>
      verified(sign, body, signature) as { providerRef: string; status: 'delivered' | 'failed' } | null,
  };
}

const STEPS: { field: keyof Draft; ask: string; read: (text: string) => string | undefined }[] = [
  {
    field: 'applianceType',
    ask: 'Is it a split, window or cassette AC?',
    read: (t) =>
      /split|window|cassette/i.exec(t)?.[0]?.toLowerCase() ?? (/don'?t know|not sure/i.test(t) ? 'unknown' : undefined),
  },
  {
    field: 'issue',
    ask: 'What is the problem: not cooling, leaking, noise, not starting, or servicing?',
    read: (t) =>
      (
        [
          [/cool/i, 'not_cooling'],
          [/leak|water/i, 'water_leak'],
          [/nois|sound/i, 'noise'],
          [/start|on/i, 'not_starting'],
          [/servic/i, 'servicing'],
        ] as const
      ).find(([pattern]) => pattern.test(t))?.[1],
  },
  {
    field: 'description',
    ask: 'Please describe it in a sentence.',
    read: (t) => (t.trim().length >= 5 ? t.trim().slice(0, 1000) : undefined),
  },
  {
    field: 'locality',
    ask: 'Which locality are you in?',
    read: (t) => (t.trim().length >= 2 ? t.trim().slice(0, 80) : undefined),
  },
  { field: 'pinCode', ask: 'What is your area PIN code?', read: (t) => /[1-9]\d{5}/.exec(t.replace(/\s/g, ''))?.[0] },
  {
    field: 'preferredTime',
    ask: 'When would you like a visit?',
    read: (t) => (t.trim().length >= 2 ? t.trim().slice(0, 120) : undefined),
  },
];

/** Fixed questions, no model. Proves the workflow; says nothing about real speech or AI quality. */
export function createScriptedAgent(allowed: boolean): IntakeAgent {
  if (!allowed) throw new Error('The scripted agent is disabled in this environment');
  return {
    next: async ({ turns, draft }) => {
      const step = STEPS.find((s) => draft[s.field] === undefined);
      if (!step) return { action: 'handoff', reason: 'complete' };
      const asked = turns.some((t) => t.role === 'agent' && t.text.endsWith(step.ask));
      const value = asked ? step.read(turns.at(-1)?.text ?? '') : undefined;
      if (value === undefined) return { action: 'say', text: step.ask };
      const following = STEPS[STEPS.indexOf(step) + 1];
      return following
        ? { action: 'update_draft', fields: { [step.field]: value }, text: following.ask }
        : { action: 'update_draft', fields: { [step.field]: value }, text: 'Thank you. Is there anything else?' };
    },
  };
}
