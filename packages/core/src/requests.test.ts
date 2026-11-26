import { describe, expect, it } from 'vitest';
import {
  AppError,
  assertTransition,
  executionApprovalInput,
  nextStates,
  providerStatus,
  REQUEST_STATES,
  scopeHash,
  transitionInput,
  trustStatus,
  type Requirements,
} from './index';

const requirements: Requirements = {
  applianceType: 'split',
  issue: 'noise',
  description: 'loud fan',
  locality: 'Baner',
  pinCode: '411045',
  preferredTime: 'Friday',
};

describe('request states', () => {
  it('reach SOURCING only through an approval', () => {
    expect(REQUEST_STATES.filter((s) => nextStates(s).includes('SOURCING'))).toEqual([
      'EXECUTION_APPROVED',
      'OPTIONS_READY',
    ]);
    expect(REQUEST_STATES.filter((s) => nextStates(s).includes('EXECUTION_APPROVED'))).toEqual(['READY']);
  });
  it('cannot be set by hand to approved, booked or completed', () => {
    for (const to of ['EXECUTION_APPROVED', 'PURCHASE_APPROVED', 'FULFILLING', 'COMPLETED']) {
      expect(transitionInput.safeParse({ version: 1, to }).success).toBe(false);
    }
    expect(nextStates('OPTIONS_READY')).not.toContain('FULFILLING');
    expect(nextStates('PURCHASE_APPROVED')).not.toContain('COMPLETED');
  });
  it('are final once closed', () => {
    for (const s of ['COMPLETED', 'CANCELLED', 'FAILED'] as const) expect(nextStates(s)).toEqual([]);
    expect(() => assertTransition('CANCELLED', 'READY')).toThrow(AppError);
  });
  it('need a reason exactly when closing', () => {
    expect(transitionInput.safeParse({ version: 1, to: 'CANCELLED' }).success).toBe(false);
    expect(transitionInput.safeParse({ version: 1, to: 'READY', reason: 'duplicate' }).success).toBe(false);
    expect(transitionInput.safeParse({ version: 1, to: 'FAILED', reason: 'no_provider_found' }).success).toBe(true);
    expect(transitionInput.safeParse({ version: 1, to: 'EXECUTION_APPROVED' }).success).toBe(false);
  });
});

describe('scope hash', () => {
  const base = { capabilityId: 'c', requirements };
  it('changes with requirements, service and fee', () => {
    const hash = scopeHash(base, 0);
    expect(scopeHash({ ...base, requirements: { ...requirements } }, 0)).toBe(hash);
    expect(scopeHash({ ...base, requirements: { ...requirements, pinCode: '411001' } }, 0)).not.toBe(hash);
    expect(scopeHash({ ...base, capabilityId: 'd' }, 0)).not.toBe(hash);
    expect(scopeHash(base, 100)).not.toBe(hash);
  });
  it('rejects negative or fractional fees', () => {
    for (const feePaise of [-1, 0.5]) {
      expect(
        executionApprovalInput.safeParse({ version: 1, feePaise, channel: 'phone', evidenceRef: 'call:1' }).success,
      ).toBe(false);
    }
  });
});

describe('provider status', () => {
  const real = { simulated: false };
  it('claims contact only when a real business was reached', () => {
    expect(providerStatus(real, [])).toBe('discovered');
    expect(
      providerStatus(real, [
        { outcome: 'no_answer', simulated: false },
        { outcome: 'wrong_number', simulated: false },
      ]),
    ).toBe('attempted');
    expect(providerStatus(real, [{ outcome: 'reached', simulated: false }])).toBe('contacted');
    expect(providerStatus(real, [{ outcome: 'reached', simulated: true }])).toBe('simulated_contact');
    expect(providerStatus({ simulated: true }, [{ outcome: 'reached', simulated: false }])).toBe('simulated_contact');
  });
});

describe('trust', () => {
  it('uses the latest decision per level', () => {
    const c = (status: 'granted' | 'revoked') => ({ level: 'contact_confirmed' as const, status });
    expect(trustStatus([])).toBe('discovered');
    expect(trustStatus([c('granted')])).toBe('contact_confirmed');
    expect(trustStatus([c('granted'), c('revoked')])).toBe('discovered');
    expect(
      trustStatus([
        c('granted'),
        { level: 'identity_checked', status: 'granted' },
        { level: 'identity_checked', status: 'revoked' },
      ]),
    ).toBe('contact_confirmed');
  });
});
