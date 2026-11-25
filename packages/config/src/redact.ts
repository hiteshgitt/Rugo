const SENSITIVE_KEY =
  /pass(word|wd)?|secret|token|authorization|cookie|otp|pin$|phone|email|contact|display_?name|address|card|upi|backup_?codes|totp/i;
const PHONE = /\+?\d(?:[\s-]?\d){9,13}\b/g;
const EMAIL = /[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi;
const URL_CREDENTIALS = /\/\/[^/\s:@]+:[^/\s@]+@/g;
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
const MASK = '[redacted]';

const scrubSegment = (text: string) =>
  text.replace(URL_CREDENTIALS, `//${MASK}@`).replace(EMAIL, MASK).replace(PHONE, MASK);

/** Masks phone numbers, emails and URL credentials, but keeps UUIDs so requests stay traceable. */
export function scrubText(text: string): string {
  let out = '';
  let last = 0;
  for (const match of text.matchAll(UUID)) {
    out += scrubSegment(text.slice(last, match.index)) + match[0];
    last = match.index + match[0].length;
  }
  return out + scrubSegment(text.slice(last));
}

function redactError(error: Error): Record<string, unknown> {
  // ORM query errors embed SQL parameters (customer data) in both message and stack.
  const isQueryError = 'params' in error || 'query' in error;
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((l) => /^\s+at /.test(l))
    .slice(0, 20);
  const code = 'code' in error && typeof error.code === 'string' ? { code: error.code } : {};
  return {
    name: error.name,
    ...code,
    message: isQueryError ? 'database query failed' : scrubText(error.message),
    stack: frames.join('\n'),
    ...(error.cause instanceof Error ? { cause: redactError(error.cause) } : {}),
  };
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[truncated]';
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Error) return redactError(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SENSITIVE_KEY.test(k) ? MASK : redact(v, depth + 1)]),
  );
}
