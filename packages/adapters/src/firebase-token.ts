/**
 * Checks a Firebase Auth ID token from the customer app, as Firebase documents for backends without the Admin SDK:
 * RS256, signed by one of Google's securetoken certificates (cached as long as Google says), issued for this
 * project, not expired, for a non-empty user id. Only phone sign-ins are accepted, and the token must carry the
 * number. No dependency: Node's crypto does the signature.
 */
import { createPublicKey, createVerify } from 'node:crypto';
import type { FirebasePhoneVerifier } from '@rugo/core';

export const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
/** Clock difference tolerated between Google and this server. */
const SKEW_S = 60;

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;

export function createFirebasePhoneVerifier(o: {
  projectId: string;
  fetch?: typeof fetch;
  now?: () => number;
}): FirebasePhoneVerifier {
  const fetchFn = o.fetch ?? fetch;
  const now = o.now ?? Date.now;
  let certs: { keys: Record<string, string>; until: number } | null = null;

  async function keys(): Promise<Record<string, string>> {
    if (certs && certs.until > now()) return certs.keys;
    const response = await fetchFn(FIREBASE_CERTS_URL, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) throw new Error(`Firebase certificates returned ${response.status}`);
    const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1] ?? 3600);
    certs = { keys: (await response.json()) as Record<string, string>, until: now() + maxAge * 1000 };
    return certs.keys;
  }

  return {
    async verify(idToken: string) {
      if (typeof idToken !== 'string' || idToken.length > 4096) return null;
      const parts = idToken.split('.');
      if (parts.length !== 3) return null;
      const [head = '', body = '', signature = ''] = parts;
      let header: Record<string, unknown>;
      let claims: Record<string, unknown>;
      try {
        header = decode(head);
        claims = decode(body);
      } catch {
        return null;
      }
      if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
      const pem = (await keys())[header.kid];
      if (!pem) return null;
      const verifier = createVerify('RSA-SHA256');
      verifier.update(`${head}.${body}`);
      // Google serves X.509 certificates; createPublicKey reads the key from them.
      if (!verifier.verify(createPublicKey(pem), Buffer.from(signature, 'base64url'))) return null;

      const t = now() / 1000;
      const firebase = claims.firebase as { sign_in_provider?: unknown } | undefined;
      const ok =
        claims.aud === o.projectId &&
        claims.iss === `https://securetoken.google.com/${o.projectId}` &&
        typeof claims.sub === 'string' &&
        claims.sub.length > 0 &&
        claims.sub.length <= 128 &&
        typeof claims.exp === 'number' &&
        claims.exp > t - SKEW_S &&
        typeof claims.iat === 'number' &&
        claims.iat <= t + SKEW_S &&
        typeof claims.auth_time === 'number' &&
        claims.auth_time <= t + SKEW_S &&
        firebase?.sign_in_provider === 'phone' &&
        typeof claims.phone_number === 'string';
      return ok ? { uid: claims.sub as string, phone: claims.phone_number as string } : null;
    },
  };
}
