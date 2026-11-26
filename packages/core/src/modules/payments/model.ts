export const PAYMENT_STATES = ['CREATED', 'LINK_ISSUED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED'] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

/** Verified provider events only. Late or out-of-order events that are not listed change nothing. */
const NEXT: Record<PaymentState, readonly PaymentState[]> = {
  CREATED: ['LINK_ISSUED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED'],
  LINK_ISSUED: ['PENDING', 'PAID', 'FAILED', 'EXPIRED'],
  PENDING: ['PAID', 'FAILED', 'EXPIRED'],
  // Money can arrive after a failure or expiry notice; it must not be lost.
  FAILED: ['PAID'],
  EXPIRED: ['PAID'],
  PAID: ['REFUNDED'],
  REFUNDED: [],
};
export const canMovePayment = (from: PaymentState, to: PaymentState): boolean => NEXT[from].includes(to);

export interface Payment {
  id: string;
  chargeId: string;
  provider: string;
  providerRef: string | null;
  amountPaise: number;
  state: PaymentState;
}

export interface VerifiedPaymentEvent {
  eventId: string;
  providerRef: string;
  kind: 'pending' | 'paid' | 'failed' | 'expired' | 'refunded';
  amountPaise: number;
  currency: string;
  refundId?: string;
}

/** Outbound port. Payment details are entered on the provider's hosted page only. */
export interface PaymentProvider {
  readonly name: string;
  /** Must be idempotent on paymentId. */
  createLink(input: {
    paymentId: string;
    amountPaise: number;
    currency: 'INR';
  }): Promise<{ providerRef: string; url: string }>;
  createRefund(input: { refundId: string; providerRef: string; amountPaise: number }): Promise<void>;
  /** Returns null unless the signature is valid. */
  verifyWebhook(rawBody: string, signature: string): VerifiedPaymentEvent | null;
}

export interface LedgerEntry {
  id: string;
  kind: 'charge' | 'reversal';
  amountPaise: number;
  reversesId: string | null;
}
/** Execution fees owed to Rugo. Separate from provider prices, credits, entitlements and customer money. */
export const ledgerBalance = (entries: readonly LedgerEntry[]): number =>
  entries.reduce((sum, e) => sum + (e.kind === 'charge' ? e.amountPaise : -e.amountPaise), 0);

export interface PaymentRepository {
  addCharge(c: { requestId: string; approvalId: string; amountPaise: number }): Promise<{ id: string }>;
  /** Null when the charge was already reversed. */
  addReversal(chargeId: string, reason: string): Promise<{ id: string } | null>;
  findCharge(id: string): Promise<(LedgerEntry & { requestId: string; reversed: boolean }) | null>;
  ledger(requestId: string): Promise<LedgerEntry[]>;
  /** Creates the open payment for a charge or returns the existing one, locked. */
  openPayment(chargeId: string, provider: string, amountPaise: number): Promise<Payment>;
  lockPayment(by: { id: string } | { provider: string; providerRef: string }): Promise<Payment | null>;
  updatePayment(id: string, change: Partial<Pick<Payment, 'state' | 'providerRef'>>): Promise<void>;
  /** False when this provider event was already recorded. */
  addEvent(e: {
    paymentId: string;
    provider: string;
    eventId: string;
    kind: string;
    amountPaise: number;
    result: string;
  }): Promise<boolean>;
  addRefund(paymentId: string, amountPaise: number): Promise<{ id: string }>;
  refunds(paymentId: string): Promise<{ id: string; amountPaise: number; state: 'PENDING' | 'SUCCEEDED' }[]>;
  markRefunded(id: string): Promise<void>;
}
