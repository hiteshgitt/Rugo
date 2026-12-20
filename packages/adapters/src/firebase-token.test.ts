import { createSign, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createFirebasePhoneVerifier, FIREBASE_CERTS_URL } from './firebase-token';

// Made fresh for each run (no key in the repo). Google serves certificates; the verifier reads a public key from
// either, so the test serves the public key itself.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CERT = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;

const NOW = 1_800_000_000_000;
const t = NOW / 1000;
const good = {
  aud: 'rugo-app',
  iss: 'https://securetoken.google.com/rugo-app',
  sub: 'uid-123',
  iat: t - 10,
  exp: t + 3000,
  auth_time: t - 10,
  phone_number: '+919812345678',
  firebase: { sign_in_provider: 'phone' },
};

function token(claims: object, key = privateKey, header: object = { alg: 'RS256', kid: 'k1' }) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const data = `${enc(header)}.${enc(claims)}`;
  const signer = createSign('RSA-SHA256');
  signer.update(data);
  return `${data}.${signer.sign(key).toString('base64url')}`;
}

function verifier() {
  const fetched: string[] = [];
  const fn = (async (url: string) => {
    fetched.push(url);
    return new Response(JSON.stringify({ k1: CERT }), { headers: { 'cache-control': 'public, max-age=600' } });
  }) as unknown as typeof fetch;
  return { v: createFirebasePhoneVerifier({ projectId: 'rugo-app', fetch: fn, now: () => NOW }), fetched };
}

describe('Firebase phone sign-in tokens', () => {
  it('accepts a phone sign-in token signed by Google for this project, and caches the certificates', async () => {
    const { v, fetched } = verifier();
    expect(await v.verify(token(good))).toEqual({ uid: 'uid-123', phone: '+919812345678' });
    expect(await v.verify(token(good))).not.toBeNull();
    expect(fetched).toEqual([FIREBASE_CERTS_URL]);
  });

  it.each([
    ['another project', { aud: 'someone-else' }],
    ['another issuer', { iss: 'https://securetoken.google.com/someone-else' }],
    ['an expired token', { exp: t - 120 }],
    ['a token from the future', { iat: t + 600 }],
    ['an empty user id', { sub: '' }],
    ['a sign-in that was not by phone', { firebase: { sign_in_provider: 'password' } }],
    ['no phone number', { phone_number: undefined }],
  ])('refuses %s', async (_, change) => {
    expect(await verifier().v.verify(token({ ...good, ...change }))).toBeNull();
  });

  it('refuses a forged signature, an unknown key, another algorithm and junk', async () => {
    const { v } = verifier();
    expect(await v.verify(token(good, other))).toBeNull();
    expect(await v.verify(token(good, privateKey, { alg: 'RS256', kid: 'nope' }))).toBeNull();
    expect(await v.verify(token(good, privateKey, { alg: 'none', kid: 'k1' }))).toBeNull();
    expect(await v.verify('not.a.token')).toBeNull();
    expect(await v.verify('x'.repeat(5000))).toBeNull();
  });
});
