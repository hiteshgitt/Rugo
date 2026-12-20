import { describe, expect, it, vi } from 'vitest';
import { AppError } from './errors';

describe('AppError', () => {
  it('is recognised by instanceof', () => {
    const e = new AppError('UNAVAILABLE', 'Sign-in codes cannot be sent yet');
    expect(e instanceof AppError).toBe(true);
    expect(e instanceof Error).toBe(true);
    expect(e.status).toBe(503);
  });

  it('is recognised when thrown by another bundled copy of the class', async () => {
    // A fresh module instance stands in for the second copy Next.js can bundle.
    vi.resetModules();
    const other = await import('./errors');
    expect(other.AppError).not.toBe(AppError);
    expect(new other.AppError('UNAVAILABLE', 'x') instanceof AppError).toBe(true);
  });

  it('does not match other errors', () => {
    expect(new Error('x') instanceof AppError).toBe(false);
    expect(Object.assign(new Error('x'), { name: 'AppError' }) instanceof AppError).toBe(false);
    expect(AppError[Symbol.hasInstance](null)).toBe(false);
  });
});
