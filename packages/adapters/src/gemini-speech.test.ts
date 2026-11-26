import { describe, expect, it } from 'vitest';
import { createGeminiSpeech } from './gemini-speech';

const respond = (parts: unknown[], status = 200) => {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return new Response(JSON.stringify({ candidates: [{ content: { parts } }] }), { status });
  }) as unknown as typeof fetch;
  return { calls, speech: createGeminiSpeech({ apiKey: 'test', fetch: fetchFn }) };
};
const signal = new AbortController().signal;

describe('Gemini speech', () => {
  it('sends the recording as WAV and returns the trimmed transcript', async () => {
    const { calls, speech } = respond([{ text: '  माझा एसी थंड होत नाही \n' }]);
    expect(await speech.transcribe(new Uint8Array([1, 2, 3]), signal)).toBe('माझा एसी थंड होत नाही');
    const parts = (calls[0]?.body.contents as { parts: { inlineData?: { mimeType: string; data: string } }[] }[])[0]
      ?.parts;
    expect(parts?.[0]?.inlineData).toEqual({ mimeType: 'audio/wav', data: 'AQID' });
  });

  it('returns empty text when nothing was said', async () => {
    expect(await respond([]).speech.transcribe(new Uint8Array([0]), signal)).toBe('');
  });

  it('returns the audio Gemini speaks', async () => {
    const { calls, speech } = respond([{ inlineData: { mimeType: 'audio/wav', data: 'UklGRg==' } }]);
    expect(await speech.speak('नमस्कार', signal)).toEqual({ mimeType: 'audio/wav', base64: 'UklGRg==' });
    expect(calls[0]?.url).toContain('tts');
  });

  it('fails on an API error or missing audio', async () => {
    await expect(respond([], 503).speech.transcribe(new Uint8Array([0]), signal)).rejects.toThrow('503');
    await expect(respond([{ text: 'no audio' }]).speech.speak('hi', signal)).rejects.toThrow('no audio');
  });
});
