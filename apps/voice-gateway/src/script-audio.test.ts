import { describe, expect, it } from 'vitest';
import { readsAsWritten, wavToPcm24k } from './script-audio';

describe('script readings', () => {
  it('accepts a faithful reading despite spacing and punctuation', () => {
    expect(readsAsWritten('Thank you. What do you need help with?', 'Thank you. Whatdo you need help with?')).toBe(
      true,
    );
    expect(readsAsWritten('If anyone is in danger, call 112 now.', 'if anyone is in danger call 112 now')).toBe(true);
  });
  it('rejects answers, additions and omissions', () => {
    expect(readsAsWritten('Thank you. What do you need help with?', 'I can help you with your AC repair today.')).toBe(
      false,
    );
    expect(
      readsAsWritten(
        'Do you agree? Please say yes or no.',
        'Do you agree? Please say yes or no. Also, I can book a visit for you right now if you like.',
      ),
    ).toBe(false);
    expect(readsAsWritten('Please never share an OTP, PIN or password.', 'Please share')).toBe(false);
    expect(readsAsWritten('Hello', '')).toBe(false);
  });
});

describe('WAV conversion', () => {
  const wav = (rate: number, samples: number[]) => {
    const b = Buffer.alloc(44 + samples.length * 2);
    b.write('RIFF', 0);
    b.writeUInt32LE(36 + samples.length * 2, 4);
    b.write('WAVEfmt ', 8);
    b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20);
    b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24);
    b.writeUInt32LE(rate * 2, 28);
    b.writeUInt16LE(2, 32);
    b.writeUInt16LE(16, 34);
    b.write('data', 36);
    b.writeUInt32LE(samples.length * 2, 40);
    samples.forEach((s, i) => b.writeInt16LE(s, 44 + i * 2));
    return b;
  };
  it('keeps 24 kHz audio as it is and resamples other rates', () => {
    expect(wavToPcm24k(wav(24_000, [1, 2, 3])).length).toBe(6);
    expect(wavToPcm24k(wav(12_000, [1, 2, 3])).length).toBe(12);
  });
  it('rejects a file with no audio', () => expect(() => wavToPcm24k(Buffer.alloc(44))).toThrow());
});
