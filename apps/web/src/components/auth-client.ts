import { z } from 'zod';

const errorBody = z.object({ message: z.string().optional() });

export type AuthResult<T> = { ok: true; data: T } | { ok: false; message: string };

export async function authPost<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<AuthResult<T>> {
  try {
    const response = await fetch(`/api/auth${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (response.ok) {
      const parsed = schema.safeParse(payload);
      return parsed.success
        ? { ok: true, data: parsed.data }
        : { ok: false, message: 'Unexpected server response. Try again.' };
    }
    if (response.status === 429) return { ok: false, message: 'Too many attempts. Wait a minute and try again.' };
    const parsed = errorBody.safeParse(payload);
    return { ok: false, message: (parsed.success && parsed.data.message) || 'That did not work. Try again.' };
  } catch {
    return { ok: false, message: 'Could not reach Rugo. Check your connection and try again.' };
  }
}
