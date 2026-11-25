import { describe, expect, it } from 'vitest';
import {
  can,
  consentInput,
  createCustomerInput,
  createCustomerService,
  currentConsents,
  hashRequest,
  hasConsent,
  normalizeIndianMobile,
  type ConsentEvent,
  type RequestContext,
  type StaffRole,
  type UnitOfWork,
} from './index';

const ctx = (role: StaffRole): RequestContext => ({ actor: { type: 'staff', id: 's1', role }, requestId: 'r1' });
const neverUow: UnitOfWork = { run: () => Promise.reject(new Error('must not touch the database')) };
const consent = {
  purpose: 'service_delivery',
  status: 'granted',
  channel: 'phone',
  noticeVersion: 'draft-1',
  evidenceRef: 'call:abc',
} as const;
const input = createCustomerInput.parse({ contact: { channel: 'phone', value: '9876543210' }, consents: [consent] });

describe('phone normalisation', () => {
  it.each(['9876543210', '+91 98765 43210', '09876543210', '0091-98765-43210', '919876543210'])('%s', (v) =>
    expect(normalizeIndianMobile(v)).toBe('+919876543210'),
  );
  it.each(['', '12345', '5876543210', '+1 415 555 2671', '98765432101', 'abcdefghij'])('rejects %s', (v) =>
    expect(() => normalizeIndianMobile(v)).toThrow(/valid Indian mobile/),
  );
});

describe('permissions', () => {
  it('denies a reviewer any change', () => {
    expect(can(ctx('reviewer').actor, 'customer:read')).toBe(true);
    expect(can(ctx('reviewer').actor, 'customer:create')).toBe(false);
    expect(can(ctx('reviewer').actor, 'consent:record')).toBe(false);
  });
  it('denies unknown roles and system actors', () => {
    expect(can({ type: 'staff', id: 'x', role: 'root' as StaffRole }, 'customer:read')).toBe(false);
    expect(can({ type: 'system', id: 'worker' }, 'customer:read')).toBe(false);
  });
});

describe('consent', () => {
  const event = (status: 'granted' | 'withdrawn'): ConsentEvent => ({
    ...consent,
    status,
    id: status,
    recordedBy: 's1',
    occurredAt: new Date(0),
  });
  it('uses the latest event', () => {
    expect(hasConsent([event('granted'), event('withdrawn')], 'service_delivery')).toBe(false);
    expect(hasConsent([event('withdrawn'), event('granted')], 'service_delivery')).toBe(true);
  });
  it('treats absence as no consent', () => {
    expect(currentConsents([])).toEqual({});
    expect(hasConsent([], 'messaging')).toBe(false);
  });
  it('rejects phone numbers as evidence references', () =>
    expect(consentInput.safeParse({ ...consent, evidenceRef: '+919876543210' }).success).toBe(false));
});

describe('customer creation guards (before any storage)', () => {
  const service = createCustomerService(neverUow);
  it('requires profile consent', () =>
    expect(
      service.create(ctx('operator'), { ...input, consents: [{ ...consent, status: 'withdrawn' }] }, 'key-12345'),
    ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' }));
  it('rejects contradictory consents', () =>
    expect(
      service.create(
        ctx('operator'),
        { ...input, consents: [consent, { ...consent, status: 'withdrawn' }] },
        'key-12345',
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' }));
  it('requires an idempotency key', () =>
    expect(service.create(ctx('operator'), input, null)).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED' }));
  it('requires permission', () =>
    expect(service.create(ctx('reviewer'), input, 'key-12345')).rejects.toMatchObject({ code: 'FORBIDDEN' }));
  it('rejects unknown fields', () =>
    expect(createCustomerInput.safeParse({ ...input, status: 'verified' }).success).toBe(false));
});

describe('hashRequest', () => {
  it('ignores key order', () =>
    expect(hashRequest({ a: 1, b: [{ c: 1, d: 2 }] })).toBe(hashRequest({ b: [{ d: 2, c: 1 }], a: 1 })));
  it('detects changes', () => expect(hashRequest({ a: 1 })).not.toBe(hashRequest({ a: 2 })));
});
