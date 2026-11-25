import { describe, expect, it } from 'vitest';
import { createLogger } from './logger';
import { redact, scrubText } from './redact';

function capture(write: (log: ReturnType<typeof createLogger>) => void): string {
  let out = '';
  write(createLogger('test', 'info', { write: (s: string) => void (out += s) }));
  return out;
}

describe('redaction', () => {
  it('masks sensitive keys at any depth', () => {
    expect(redact({ a: { password: 'x', list: [{ phone: '1' }] }, ok: 1 })).toEqual({
      a: { password: '[redacted]', list: [{ phone: '[redacted]' }] },
      ok: 1,
    });
  });
  it('masks phone numbers, emails and URL credentials in free text', () => {
    const text = scrubText('call +91 98765 43210 or a.b@example.com via postgres://u:p@h/db');
    expect(text).not.toMatch(/98765|example\.com|u:p/);
  });
  it('keeps UUIDs intact', () => {
    const id = '01234567-8901-4234-8567-890123456789';
    expect(scrubText(`request ${id}`)).toBe(`request ${id}`);
  });
  it('never logs ORM query parameters', () => {
    const error = Object.assign(new Error('Failed query: insert params: Asha'), { query: 'insert', params: ['Asha'] });
    const out = capture((log) => log.error({ err: error }, 'boom'));
    expect(out).toContain('database query failed');
    expect(out).not.toContain('Asha');
  });
  it('scrubs the log message itself', () => {
    expect(capture((log) => log.info('from 9876543210'))).not.toContain('9876543210');
  });
});
