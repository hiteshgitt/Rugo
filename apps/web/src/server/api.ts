import { AppError, type RequestContext } from '@rugo/core';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { container } from './container';
import { requireStaff } from './session';

const MAX_BODY_BYTES = 64 * 1024;

export interface StaffCall {
  ctx: RequestContext;
  request: Request;
  idempotencyKey: string | null;
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json({ data }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export function failure(error: unknown, requestId: string): Response {
  let app: AppError;
  if (error instanceof AppError) app = error;
  else if (error instanceof z.ZodError) {
    const details = error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    app = new AppError('VALIDATION_FAILED', 'Check the submitted fields', details);
  } else {
    container().log.error({ err: error, requestId }, 'unhandled request error');
    app = new AppError('INTERNAL', 'Something went wrong');
  }
  const { code, message, details } = app;
  return Response.json(
    { error: { code, message, ...(details === undefined ? {} : { details }) }, requestId },
    { status: app.status, headers: { 'Cache-Control': 'no-store', 'X-Request-Id': requestId } },
  );
}

function assertSameOrigin(request: Request): void {
  if (['GET', 'HEAD'].includes(request.method)) return;
  if (request.headers.get('origin') !== new URL(container().env.APP_URL).origin) {
    throw new AppError('FORBIDDEN', 'Cross-origin request rejected');
  }
}

export async function readText(request: Request, maxBytes = MAX_BODY_BYTES): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * The caller's IP, only when a proxy in front sets a header for it that clients cannot fake (`CLIENT_IP_HEADER`).
 * Null otherwise: limits keyed on it are then skipped rather than trusting a header anyone can send.
 */
export function clientIp(request: Request): string | null {
  const header = container().env.CLIENT_IP_HEADER;
  const value = header ? request.headers.get(header)?.trim() : null;
  return value && /^[0-9a-fA-F:.]{3,45}$/.test(value) ? value : null;
}

/** `maxBytes`: only routes that take a photo raise the 64 KB limit. */
export async function readJson<T>(request: Request, schema: z.ZodType<T>, maxBytes?: number): Promise<T> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Send application/json');
  }
  const raw = await readText(request, maxBytes);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new AppError('VALIDATION_FAILED', 'Request body is not valid JSON');
  }
  return schema.parse(body);
}

/** Wraps a staff endpoint with request id, origin check, authentication, MFA and error mapping. */
export async function staffRoute(request: Request, handler: (call: StaffCall) => Promise<Response>): Promise<Response> {
  const requestId = randomUUID();
  const started = performance.now();
  let response: Response;
  try {
    assertSameOrigin(request);
    const { actor } = await requireStaff(request.headers);
    response = await handler({
      ctx: { actor, requestId },
      request,
      idempotencyKey: request.headers.get('idempotency-key'),
    });
    response.headers.set('X-Request-Id', requestId);
  } catch (error) {
    response = failure(error, requestId);
  }
  container().log.info(
    {
      requestId,
      method: request.method,
      path: new URL(request.url).pathname,
      status: response.status,
      ms: Math.round(performance.now() - started),
    },
    'request',
  );
  return response;
}

/** Customer link endpoints: no session. The token in the body is the credential. */
export async function customerRoute(
  request: Request,
  handler: (requestId: string) => Promise<Response>,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const response = await handler(requestId);
    response.headers.set('X-Request-Id', requestId);
    return response;
  } catch (error) {
    return failure(error, requestId);
  }
}

/** Provider callbacks: no session or origin. The adapter verifies the signature over the raw body. */
export async function webhookRoute(
  request: Request,
  handler: (call: { ctx: RequestContext; body: string; signature: string }) => Promise<Response>,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    return await handler({
      ctx: { actor: { type: 'system', id: 'webhook' }, requestId },
      body: await readText(request),
      signature: request.headers.get('x-rugo-signature') ?? '',
    });
  } catch (error) {
    return failure(error, requestId);
  }
}

/** Customer app endpoints with no session yet (sign-in). No cookies are involved, so no origin check. */
export async function appPublicRoute(
  request: Request,
  handler: (requestId: string) => Promise<Response>,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    const response = await handler(requestId);
    response.headers.set('X-Request-Id', requestId);
    return response;
  } catch (error) {
    return failure(error, requestId);
  }
}

/** Customer app endpoints: `Authorization: Bearer <token>` from app sign-in. Never accepts a staff session. */
export async function appRoute(
  request: Request,
  handler: (call: { ctx: RequestContext; token: string }) => Promise<Response>,
): Promise<Response> {
  return appPublicRoute(request, async () => {
    const token = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
    const ctx = token ? await container().appAuth.authenticate(token) : null;
    if (!ctx) throw new AppError('UNAUTHENTICATED', 'Sign in again');
    return handler({ ctx, token });
  });
}
