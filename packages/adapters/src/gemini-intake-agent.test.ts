import { agentOutput } from '@rugo/core';
import { describe, expect, it } from 'vitest';
import { createGeminiIntakeAgent, shapeReply } from './gemini-intake-agent';

const reply = (payload: unknown, status = 200) =>
  (async () =>
    new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }), {
      status,
    })) as unknown as typeof fetch;
const ask = (f: typeof fetch) =>
  createGeminiIntakeAgent({ apiKey: 'test', fetch: f }).next({
    turns: [{ role: 'customer', text: 'my AC is not cooling' }],
    draft: {},
    signal: new AbortController().signal,
  });

describe('Gemini intake agent', () => {
  it('shapes replies into the allowed actions', () => {
    expect(shapeReply({ action: 'handoff', reason: 'complete', text: 'bye', fields: {} })).toEqual({
      action: 'handoff',
      reason: 'complete',
    });
    expect(shapeReply({ action: 'update_draft', text: 'ok', fields: { locality: 'Baner', pinCode: '' } })).toEqual({
      action: 'update_draft',
      fields: { locality: 'Baner' },
      text: 'ok',
    });
    expect(shapeReply({ action: 'update_draft', text: 'ok', fields: {} })).toEqual({ action: 'say', text: 'ok' });
  });

  it('returns a reply the service accepts', async () => {
    const out = await ask(reply({ action: 'update_draft', text: 'Which area?', fields: { issue: 'not_cooling' } }));
    expect(agentOutput.safeParse(out).success).toBe(true);
  });

  it('does not hide replies the service must reject', async () => {
    expect(agentOutput.safeParse(await ask(reply({ action: 'book' }))).success).toBe(false);
    expect(agentOutput.safeParse(await ask(reply({ action: 'handoff', reason: 'agent_failed' }))).success).toBe(false);
  });

  it('fails on an API error so the service hands the call to a person', async () => {
    await expect(ask(reply({}, 429))).rejects.toThrow('429');
  });

  it('needs a key', () => expect(() => createGeminiIntakeAgent({ apiKey: '' })).toThrow());
});
