import { createGeminiSpeech, openGeminiLive, type LiveSession } from '@rugo/adapters';
import { SCRIPT } from '@rugo/core';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const RATE = 24_000;
const VOICE = 'Kore';

/** Raw PCM from a WAV file, resampled to 24 kHz mono 16-bit if needed. */
export function wavToPcm24k(wav: Buffer): Buffer {
  let offset = 12;
  let rate = RATE;
  let channels = 1;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      channels = wav.readUInt16LE(offset + 10);
      rate = wav.readUInt32LE(offset + 12);
    }
    if (id === 'data') {
      const data = wav.subarray(offset + 8, offset + 8 + size);
      const frames = Math.floor(data.length / (2 * channels));
      const mono = new Int16Array(frames);
      for (let i = 0; i < frames; i += 1) mono[i] = data.readInt16LE(i * 2 * channels);
      if (rate === RATE) return Buffer.from(mono.buffer);
      const out = new Int16Array(Math.floor((frames * RATE) / rate));
      for (let i = 0; i < out.length; i += 1) out[i] = mono[Math.min(frames - 1, Math.floor((i * rate) / RATE))] ?? 0;
      return Buffer.from(out.buffer);
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('No audio in WAV');
}

const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/**
 * True when a reading matches the script closely enough to be played as the script. Compares letters only, since
 * transcripts drop or add spaces and punctuation: at least 90% of the script must appear, in order.
 */
export function readsAsWritten(script: string, heard: string): boolean {
  const a = [...letters(script)];
  const b = [...letters(heard)];
  if (!a.length || b.length > a.length * 1.3) return false;
  let previous = new Array<number>(b.length + 1).fill(0);
  for (const ch of a) {
    const row = [0];
    for (let j = 1; j <= b.length; j += 1)
      row[j] = ch === b[j - 1] ? (previous[j - 1] ?? 0) + 1 : Math.max(previous[j] ?? 0, row[j - 1] ?? 0);
    previous = row;
  }
  return (previous[b.length] ?? 0) / a.length >= 0.9;
}

async function readAloud(apiKey: string, text: string): Promise<{ pcm: Buffer; heard: string }> {
  const chunks: Buffer[] = [];
  let heard = '';
  let session: LiveSession | null = null;
  let finish: (error: Error | null) => void = () => undefined;
  const done = new Promise<void>((resolve, reject) => {
    finish = (error) => (error ? reject(error) : resolve());
  });
  const timer = setTimeout(() => finish(new Error('reading timed out')), 30_000);
  try {
    session = await openGeminiLive({
      apiKey,
      mode: 'read',
      voice: VOICE,
      handlers: {
        onAudio: (pcm) => chunks.push(pcm),
        onAgentText: (t) => (heard += t),
        // The transcript can trail the end of the audio slightly.
        onTurnComplete: () =>
          setTimeout(() => finish(chunks.length ? null : new Error('reading produced no audio')), 800),
      },
    });
    session.sendText(`Read this aloud exactly, and say nothing else:\n\"${text}\"`);
    await done;
    return { pcm: Buffer.concat(chunks), heard };
  } finally {
    clearTimeout(timer);
    session?.close();
  }
}

/**
 * The fixed lines (disclosure, consent, safety, handoff) are spoken word for word, never improvised by the model.
 * Each is voiced once, by text-to-speech or else by the live model reading it (kept only if its transcript matches),
 * and saved on disk so daily free-tier limits cannot silence a call.
 */
/** 24 kHz mono PCM wrapped as WAV, for checking a reading with speech-to-text. */
export function pcm24kToWav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function createScriptAudio(apiKey: string, dir: string, log: (m: string) => void) {
  const speech = createGeminiSpeech({ apiKey, voice: VOICE });
  const cache = new Map<string, Promise<Buffer | null>>();
  const file = (text: string) => join(dir, `${createHash('sha256').update(`${VOICE}\n${text}`).digest('hex')}.pcm`);
  const load = (text: string) => {
    const p = (async () => {
      const path = file(text);
      const saved = await readFile(path).catch(() => null);
      if (saved) return saved;
      let pcm: Buffer;
      try {
        const a = await speech.speak(text, AbortSignal.timeout(30_000));
        pcm = wavToPcm24k(Buffer.from(a.base64, 'base64'));
      } catch {
        // The live model's own transcript is sometimes empty or clipped; try a few readings.
        let last: unknown;
        let read: Buffer | null = null;
        for (let attempt = 0; attempt < 3 && !read; attempt += 1) {
          try {
            const reading = await readAloud(apiKey, text);
            // The model's own transcript is sometimes missing; then the audio itself is transcribed and checked.
            const heard =
              reading.heard.trim() || (await speech.transcribe(pcm24kToWav(reading.pcm), AbortSignal.timeout(30_000)));
            if (readsAsWritten(text, heard)) read = reading.pcm;
            else last = new Error(`reading did not match the script: "${heard.slice(0, 120)}"`);
          } catch (err) {
            last = err;
          }
        }
        if (!read) throw last instanceof Error ? last : new Error('reading failed');
        pcm = read;
      }
      await mkdir(dir, { recursive: true });
      await writeFile(path, pcm);
      return pcm;
    })().catch((err: unknown) => {
      log(`script line could not be voiced: ${err instanceof Error ? err.message : 'error'}`);
      cache.delete(text);
      return null;
    });
    cache.set(text, p);
    return p;
  };
  // One at a time: free-tier keys allow only a few live sessions at once.
  void (async () => {
    for (const text of Object.values(SCRIPT)) await (cache.get(text) ?? load(text));
  })();
  return (text: string): Promise<Buffer | null> => cache.get(text) ?? load(text);
}
