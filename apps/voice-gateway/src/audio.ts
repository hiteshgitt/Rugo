/** 16-bit mono PCM helpers. Phone lines and the live model use different rates. */

/** Linear-interpolation resampling of 16-bit little-endian mono PCM. */
export function resample(pcm: Buffer, from: number, to: number): Buffer {
  if (from === to) return pcm;
  const input = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const out = new Int16Array(Math.floor((input.length * to) / from));
  for (let i = 0; i < out.length; i += 1) {
    const pos = (i * from) / to;
    const j = Math.floor(pos);
    const a = input[j] ?? 0;
    const b = input[j + 1] ?? a;
    out[i] = Math.round(a + (b - a) * (pos - j));
  }
  return Buffer.from(out.buffer);
}

/** Cuts a stream into fixed-size chunks, keeping the remainder for the next call. */
export class Chunker {
  private rest = Buffer.alloc(0);
  constructor(private readonly size: number) {}
  push(pcm: Buffer): Buffer[] {
    let data = Buffer.concat([this.rest, pcm]);
    const chunks: Buffer[] = [];
    while (data.length >= this.size) {
      chunks.push(data.subarray(0, this.size));
      data = data.subarray(this.size);
    }
    this.rest = data;
    return chunks;
  }
  /** The remainder, padded with silence to a whole chunk. */
  flush(): Buffer | null {
    if (!this.rest.length) return null;
    const out = Buffer.alloc(this.size);
    this.rest.copy(out);
    this.rest = Buffer.alloc(0);
    return out;
  }
  clear(): void {
    this.rest = Buffer.alloc(0);
  }
}
