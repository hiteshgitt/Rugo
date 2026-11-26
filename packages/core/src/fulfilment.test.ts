import { describe, expect, it } from 'vitest';
import {
  canMovePayment,
  currentQuotes,
  ledgerBalance,
  PAYMENT_STATES,
  quoteHash,
  quoteInput,
  type Quote,
} from './index';

const now = new Date('2026-12-01T00:00:00Z');
const quote = (change: Partial<Quote> = {}): Quote => ({
  id: 'q1',
  requestId: 'r',
  businessId: 'b1',
  attemptId: 'a',
  scopeHash: 's',
  status: 'active',
  simulated: false,
  totalPaise: 50_000,
  taxIncluded: true,
  includes: 'visit',
  availability: 'Friday',
  warranty: '30 days',
  cancellationTerms: 'free',
  paymentTiming: 'after_service',
  confirmerRole: 'owner',
  expiresAt: new Date('2026-12-02T00:00:00Z'),
  recordedBy: 'x',
  createdAt: now,
  ...change,
});

describe('current quotes', () => {
  it('keeps the newest per business', () =>
    expect(currentQuotes([quote(), quote({ id: 'q2', totalPaise: 1000 })], 's', now).map((q) => q.id)).toEqual(['q2']));
  it('drops expired, withdrawn and other-scope quotes, without reviving an older one', () => {
    for (const change of [{ expiresAt: now }, { status: 'withdrawn' as const }, { scopeHash: 'other' }]) {
      expect(currentQuotes([quote(), quote({ id: 'q2', ...change })], 's', now)).toEqual([]);
    }
  });
});

it('a quote hash changes with every term the customer sees', () => {
  const changes: Partial<Quote>[] = [
    { id: 'z' },
    { businessId: 'z' },
    { scopeHash: 'z' },
    { totalPaise: 1 },
    { taxIncluded: false },
    { includes: 'z' },
    { availability: 'z' },
    { warranty: 'z' },
    { cancellationTerms: 'z' },
    { paymentTiming: 'before_service' },
    { expiresAt: now },
  ];
  for (const change of changes) expect(quoteHash(quote(change))).not.toBe(quoteHash(quote()));
});

it('rejects fractional, zero and implausible totals', () => {
  for (const totalPaise of [0, -1, 100.5, 10_000_001])
    expect(quoteInput.shape.totalPaise.safeParse(totalPaise).success).toBe(false);
});

describe('payments', () => {
  it('never leave PAID except by refund, and never leave REFUNDED', () => {
    expect(PAYMENT_STATES.filter((s) => canMovePayment('PAID', s))).toEqual(['REFUNDED']);
    expect(PAYMENT_STATES.filter((s) => canMovePayment('REFUNDED', s))).toEqual([]);
  });
  it('accept money that arrives after a failure or expiry', () => {
    expect(canMovePayment('FAILED', 'PAID')).toBe(true);
    expect(canMovePayment('EXPIRED', 'PAID')).toBe(true);
  });
  it('ledger nets charges and reversals', () =>
    expect(
      ledgerBalance([
        { id: '1', kind: 'charge', amountPaise: 500, reversesId: null },
        { id: '2', kind: 'charge', amountPaise: 300, reversesId: null },
        { id: '3', kind: 'reversal', amountPaise: 500, reversesId: '1' },
      ]),
    ).toBe(300));
});
