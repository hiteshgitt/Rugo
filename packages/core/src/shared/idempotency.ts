import { createHash } from 'node:crypto';
import { AppError } from './errors';
import type { Repositories, UnitOfWork } from './ports';

export interface IdempotencyRecord {
  requestHash: string;
  response: unknown;
}

const KEY = /^[A-Za-z0-9_-]{8,128}$/;

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => [k, canonical(v)]),
  );
}

export const hashRequest = (value: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');

/**
 * Executes `work` at most once per (scope, key). The key is claimed inside the same transaction, so a
 * failure rolls the claim back and a retry is safe. `work` must return ids and states, not personal data.
 */
export async function runIdempotent<T>(
  uow: UnitOfWork,
  input: { scope: string; key: string | null; request: unknown },
  work: (repos: Repositories) => Promise<T>,
): Promise<{ result: T; replayed: boolean }> {
  const { scope, key } = input;
  if (!key) throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header');
  if (!KEY.test(key)) throw new AppError('VALIDATION_FAILED', 'Idempotency-Key must be 8–128 URL-safe characters');
  const requestHash = hashRequest(input.request);

  return uow.run(async (repos) => {
    if (await repos.idempotency.claim(scope, key, requestHash)) {
      const result = await work(repos);
      await repos.idempotency.complete(scope, key, result);
      return { result, replayed: false };
    }
    const existing = await repos.idempotency.find(scope, key);
    if (!existing) throw new AppError('CONFLICT', 'Request is being processed; retry shortly');
    if (existing.requestHash !== requestHash) {
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was used with a different request');
    }
    return { result: existing.response as T, replayed: true };
  });
}
