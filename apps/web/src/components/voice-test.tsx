'use client';

import { useRef, useState } from 'react';

interface Reply {
  ref?: string;
  heard?: string;
  say: string;
  then: 'listen' | 'transfer' | 'end';
  audio: { mimeType: string; base64: string } | null;
  ms?: { transcribe: number; agent: number; speak: number };
}
interface Line {
  who: 'Caller' | 'Rugo' | 'Note';
  text: string;
}

/** Encodes mono samples as 16-bit PCM WAV. */
function wav(samples: Float32Array, rate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buffer);
  const text = (offset: number, s: string) => [...s].forEach((c, i) => v.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Decodes the recording and resamples it, so "phone quality" really is 8 kHz audio. */
async function toWav(recording: Blob, rate: number): Promise<Blob> {
  const decoded = await new AudioContext().decodeAudioData(await recording.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  return wav((await offline.startRendering()).getChannelData(0), rate);
}

async function play(audio: Reply['audio']): Promise<void> {
  if (!audio) return;
  const bytes = Uint8Array.from(atob(audio.base64), (c) => c.charCodeAt(0));
  const context = new AudioContext();
  const buffer = await context.decodeAudioData(bytes.buffer);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  await new Promise<void>((resolve) => {
    source.onended = () => resolve();
    source.start();
  });
}

async function post(url: string, body?: Blob): Promise<Reply> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': body ? 'audio/wav' : 'application/json' },
    body: body ?? '{}',
  });
  const payload = (await response.json()) as { data?: Reply; error?: { message: string } };
  if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Request failed');
  return payload.data;
}

export function VoiceTest() {
  const [lines, setLines] = useState<Line[]>([]);
  const [ref, setRef] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'recording' | 'busy' | 'ended'>('idle');
  const [phone, setPhone] = useState(true);
  const recorder = useRef<MediaRecorder | null>(null);
  const add = (line: Line) => setLines((l) => [...l, line]);

  async function respond(reply: Reply) {
    if (reply.say) add({ who: 'Rugo', text: reply.say });
    if (reply.ms)
      add({
        who: 'Note',
        text: `Speech to text ${reply.ms.transcribe} ms, reply ${reply.ms.agent} ms, voice ${reply.ms.speak} ms`,
      });
    await play(reply.audio);
    if (reply.then !== 'listen') {
      add({ who: 'Note', text: reply.then === 'transfer' ? 'Handed to a person. Call ended.' : 'Call ended.' });
      setState('ended');
    } else setState('idle');
  }

  async function run(task: () => Promise<void>) {
    setState('busy');
    try {
      await task();
    } catch (error) {
      add({ who: 'Note', text: error instanceof Error ? error.message : 'Something went wrong' });
      setState(ref ? 'idle' : 'ended');
    }
  }

  const start = () =>
    run(async () => {
      setLines([]);
      const reply = await post('/api/v1/voice-test/sessions');
      setRef(reply.ref ?? null);
      await respond(reply);
    });

  async function record() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream);
    r.ondataavailable = (e) => chunks.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      void run(async () => {
        const audio = await toWav(new Blob(chunks, { type: r.mimeType }), phone ? 8000 : 16000);
        const reply = await post(`/api/v1/voice-test/sessions/${encodeURIComponent(ref ?? '')}/turns`, audio);
        add({ who: 'Caller', text: reply.heard || '(nothing heard)' });
        await respond(reply);
      });
    };
    recorder.current = r;
    r.start();
    setState('recording');
  }

  const end = () =>
    run(async () => {
      if (ref) await post(`/api/v1/voice-test/sessions/${encodeURIComponent(ref)}/end`);
      add({ who: 'Note', text: 'Call ended.' });
      setState('ended');
    });

  return (
    <section aria-label="Test call">
      <label className="mb-4 flex items-center gap-2">
        <input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} />
        Phone quality (8 kHz), like a real call
      </label>
      <div className="mb-6 flex flex-wrap gap-3">
        {(state === 'idle' && !ref) || state === 'ended' ? (
          <button className="button" type="button" onClick={() => void start()}>
            Start test call
          </button>
        ) : null}
        {state === 'idle' && ref && (
          <>
            <button className="button" type="button" onClick={() => void record()}>
              Speak
            </button>
            <button className="button-quiet" type="button" onClick={() => void end()}>
              Hang up
            </button>
          </>
        )}
        {state === 'recording' && (
          <button className="button" type="button" onClick={() => recorder.current?.stop()}>
            Stop and send
          </button>
        )}
        {state === 'busy' && <p role="status">Working…</p>}
      </div>
      <ol aria-live="polite" className="space-y-2">
        {lines.map((line, i) => (
          <li key={i} className={line.who === 'Note' ? 'text-sm opacity-70' : ''}>
            {line.who !== 'Note' && <strong>{line.who}: </strong>}
            {line.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
