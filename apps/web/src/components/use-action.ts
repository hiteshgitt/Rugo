'use client';

import { useRef, useState } from 'react';
import { z } from 'zod';

const failureBody = z.object({ error: z.object({ message: z.string() }) });

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keys = useRef(new Map<string, string>());

  /** Retrying an identical call reuses its key, so a lost response cannot cause a second write. */
  async function run<T>(
    method: 'POST' | 'PATCH' | 'PUT',
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<T | null> {
    const payload = JSON.stringify(body);
    const signature = `${method} ${path} ${payload}`;
    const key = keys.current.get(signature) ?? crypto.randomUUID();
    keys.current.set(signature, key);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: payload,
      });
      const json: unknown = await response.json().catch(() => null);
      if (response.ok) {
        keys.current.delete(signature);
        const parsed = z.object({ data: schema }).safeParse(json);
        if (parsed.success) return parsed.data.data;
        setError('Saved, but the response was unexpected. Reload the page.');
        return null;
      }
      const parsed = failureBody.safeParse(json);
      setError(parsed.success ? parsed.data.error.message : 'That did not work. Try again.');
    } catch {
      setError('Could not reach Rugo. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
    return null;
  }
  return { run, busy, error };
}
