import { describe, expect, it } from 'vitest';
import { Chunker, resample } from './audio';

const pcm = (samples: number[]) => Buffer.from(new Int16Array(samples).buffer);
const samples = (b: Buffer) => [...new Int16Array(b.buffer, b.byteOffset, b.length / 2)];

describe('resample', () => {
  it('keeps the same rate untouched', () => expect(resample(pcm([1, 2, 3]), 16_000, 16_000)).toEqual(pcm([1, 2, 3])));
  it('turns 24 kHz into 16 kHz with interpolation', () => {
    const out = samples(resample(pcm([0, 300, 600, 900, 1200, 1500]), 24_000, 16_000));
    expect(out).toEqual([0, 450, 900, 1350]);
  });
  it('doubles 8 kHz to 16 kHz', () =>
    expect(samples(resample(pcm([0, 100]), 8_000, 16_000))).toEqual([0, 50, 100, 100]));
});

describe('Chunker', () => {
  it('emits whole chunks and pads the rest with silence', () => {
    const c = new Chunker(4);
    expect(c.push(Buffer.from([1, 2, 3])).length).toBe(0);
    expect(c.push(Buffer.from([4, 5, 6, 7, 8, 9]))).toEqual([Buffer.from([1, 2, 3, 4]), Buffer.from([5, 6, 7, 8])]);
    expect(c.flush()).toEqual(Buffer.from([9, 0, 0, 0]));
    expect(c.flush()).toBeNull();
  });
  it('drops buffered audio when cleared', () => {
    const c = new Chunker(4);
    c.push(Buffer.from([1, 2]));
    c.clear();
    expect(c.flush()).toBeNull();
  });
});
