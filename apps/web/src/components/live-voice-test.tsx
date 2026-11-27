'use client';

import { useEffect, useRef, useState } from 'react';

interface Line {
  id: number;
  who: 'Caller' | 'Rugo' | 'Note';
  text: string;
  final: boolean;
}
type GatewayEvent =
  | { type: 'caller' | 'agent'; text: string; final: boolean; scripted?: boolean }
  | { type: 'state'; state: string; then?: string; reason?: string }
  | { type: 'draft'; fields: Record<string, string> }
  | { type: 'clear' }
  | { type: 'busy' };

const MIC_RATE = 16_000;
const PLAY_RATE = 24_000;
const FIELD_NAMES: Record<string, string> = {
  customerName: 'Name',
  applianceType: 'AC type',
  issue: 'Problem',
  description: 'Description',
  locality: 'Area',
  pinCode: 'PIN code',
  preferredTime: 'Visit time',
};

/** Plays 24 kHz PCM as it arrives, and can stop everything at once when the caller interrupts. */
class Player {
  private context = new AudioContext({ sampleRate: PLAY_RATE });
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  play(pcm: ArrayBuffer): void {
    const samples = new Int16Array(pcm);
    const buffer = this.context.createBuffer(1, samples.length, PLAY_RATE);
    const channel = buffer.getChannelData(0);
    samples.forEach((s, i) => (channel[i] = s / 0x8000));
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    this.next = Math.max(this.next, this.context.currentTime + 0.05);
    source.start(this.next);
    this.next += buffer.duration;
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }
  clear(): void {
    this.sources.forEach((s) => s.stop());
    this.sources.clear();
    this.next = 0;
  }
  close(): void {
    void this.context.close();
  }
}

/** Streams the microphone as 16 kHz PCM. "Phone quality" records at 8 kHz and doubles each sample. */
async function startMic(phone: boolean, send: (pcm: ArrayBuffer) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const rate = phone ? 8_000 : MIC_RATE;
  const context = new AudioContext({ sampleRate: rate });
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessor needs no extra script file, which the page's security policy would not allow.
  const processor = context.createScriptProcessor(phone ? 512 : 1024, 1, 1);
  processor.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0);
    const factor = MIC_RATE / rate;
    const out = new Int16Array(input.length * factor);
    for (let i = 0; i < out.length; i += 1) {
      const s = input[Math.floor(i / factor)] ?? 0;
      out[i] = Math.max(-1, Math.min(1, s)) * 0x7fff;
    }
    send(out.buffer);
  };
  source.connect(processor);
  processor.connect(context.destination);
  return () => {
    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  };
}

interface Ticket {
  url: string;
  ticket: string;
}

/** Staff browser test: a ticket from the staff session. */
async function staffTicket(): Promise<Ticket> {
  const response = await fetch('/api/v1/voice-test/live-ticket', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const payload = (await response.json()) as { data?: Ticket; error?: { message: string } };
  if (!payload.data) throw new Error(payload.error?.message ?? 'Could not start the call');
  return payload.data;
}

export function LiveVoiceTest({
  getTicket = staffTicket,
  intro = 'Talk as on a phone call. Rugo answers as soon as you pause, and you can interrupt it at any time. Use headphones if it hears itself.',
}: {
  getTicket?: () => Promise<Ticket>;
  intro?: string;
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'connecting' | 'on-call' | 'ended'>('idle');
  const [phone, setPhone] = useState(true);
  const cleanup = useRef<() => void>(() => undefined);
  const ids = useRef(0);

  useEffect(() => () => cleanup.current(), []);

  /** Updates the last unfinished line from the same speaker, or starts a new one. */
  const show = (who: Line['who'], text: string, final: boolean) =>
    setLines((all) => {
      const last = all.at(-1);
      if (last && last.who === who && !last.final) return [...all.slice(0, -1), { ...last, text, final }];
      ids.current += 1;
      return [...all, { id: ids.current, who, text, final }];
    });

  async function call() {
    setLines([]);
    setDraft({});
    setStatus('connecting');
    try {
      const pass = await getTicket();
      const player = new Player();
      const ws = new WebSocket(`${pass.url}?ticket=${encodeURIComponent(pass.ticket)}`);
      ws.binaryType = 'arraybuffer';
      let stopMic = () => undefined as void;
      const end = () => {
        stopMic();
        setStatus('ended');
      };
      cleanup.current = () => {
        if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"hangup"}');
        ws.close();
        stopMic();
        player.close();
      };
      ws.onopen = async () => {
        setStatus('on-call');
        stopMic = await startMic(phone, (pcm) => ws.readyState === WebSocket.OPEN && ws.send(pcm));
      };
      ws.onmessage = (e: MessageEvent<ArrayBuffer | string>) => {
        if (typeof e.data !== 'string') return player.play(e.data);
        const event = JSON.parse(e.data) as GatewayEvent;
        if (event.type === 'clear') player.clear();
        else if (event.type === 'caller') show('Caller', event.text, event.final);
        else if (event.type === 'agent') show('Rugo', event.text, event.final);
        else if (event.type === 'draft') setDraft((d) => ({ ...d, ...event.fields }));
        else if (event.type === 'busy') show('Note', 'All test lines are busy. Try again in a minute.', true);
        else if (event.type === 'state' && event.state === 'ended') {
          show(
            'Note',
            event.then === 'transfer' ? `Handed to a person (${event.reason ?? 'done'}).` : 'Call ended.',
            true,
          );
          end();
        }
      };
      ws.onclose = end;
      ws.onerror = () => show('Note', 'The connection failed.', true);
    } catch (error) {
      show('Note', error instanceof Error ? error.message : 'Something went wrong', true);
      setStatus('ended');
    }
  }

  return (
    <section aria-label="Live test call">
      <p className="mb-4">{intro}</p>
      <label className="mb-4 flex items-center gap-2">
        <input
          type="checkbox"
          checked={phone}
          disabled={status === 'on-call' || status === 'connecting'}
          onChange={(e) => setPhone(e.target.checked)}
        />
        Phone quality (8 kHz), like a real call
      </label>
      <div className="mb-6 flex flex-wrap gap-3">
        {status === 'idle' || status === 'ended' ? (
          <button className="button" type="button" onClick={() => void call()}>
            Start live call
          </button>
        ) : (
          <button className="button" type="button" onClick={() => cleanup.current()}>
            Hang up
          </button>
        )}
        {status === 'connecting' && <p role="status">Connecting…</p>}
        {status === 'on-call' && <p role="status">On call: speak now</p>}
      </div>
      {Object.keys(draft).length > 0 && (
        <dl className="mb-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded border border-ink/30 p-3">
          {Object.entries(draft).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-semibold">{FIELD_NAMES[k] ?? k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <ol aria-live="polite" className="space-y-2">
        {lines.map((line) => (
          <li key={line.id} className={line.who === 'Note' ? 'text-sm opacity-70' : line.final ? '' : 'opacity-70'}>
            {line.who !== 'Note' && <strong>{line.who}: </strong>}
            {line.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
