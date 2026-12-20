export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  UNAUTHENTICATED: 401,
  MFA_REQUIRED: 403,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  IDEMPOTENCY_KEY_REUSED: 409,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  CONSENT_REQUIRED: 422,
  APPROVAL_REQUIRED: 422,
  UNSUPPORTED_REQUEST: 422,
  NOT_PERMITTED_BY_POLICY: 422,
  INVALID_TRANSITION: 409,
  RATE_LIMITED: 429,
  VERSION_CONFLICT: 409,
  INTERNAL: 500,
  UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

const BRAND = Symbol.for('rugo.AppError');

/** An expected failure. `message` and `details` are shown to the caller: no personal data. */
export class AppError extends Error {
  /**
   * Next.js can bundle this package more than once (route and server-component layers), giving two `AppError`
   * classes. A plain `instanceof` then fails across copies and an expected error becomes a 500, so the check
   * looks for a shared brand instead.
   */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[BRAND] === true;
  }
  readonly [BRAND] = true;
  override readonly name = 'AppError';
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
  get status(): number {
    return ERROR_STATUS[this.code];
  }
}
