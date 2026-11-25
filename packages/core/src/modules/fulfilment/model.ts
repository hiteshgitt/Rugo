import { z } from 'zod';
import { hashRequest } from '../../shared/idempotency';

const evidenceRef = z.string().regex(/^[A-Za-z][A-Za-z0-9:_-]{0,99}$/);
const version = z.int().positive();
const text = (max: number) => z.string().trim().min(2).max(max);
/** ₹1 to ₹1,00,000: a sanity limit for the pilot category. */
const paise = z.int().min(100).max(10_000_000);

export const quoteInput = z.strictObject({
  version,
  businessId: z.uuid(),
  attemptId: z.uuid(),
  totalPaise: paise,
  taxIncluded: z.boolean(),
  includes: text(500),
  availability: text(200),
  warranty: text(200),
  cancellationTerms: text(300),
  paymentTiming: z.enum(['after_service', 'before_service']),
  confirmerRole: z.enum(['owner', 'technician', 'staff']),
  expiresAt: z.coerce.date(),
});
export type QuoteInput = z.infer<typeof quoteInput>;

/** Immutable. A change is a new row; the newest row per business is the current one. */
export interface Quote extends Omit<QuoteInput, 'version'> {
  id: string;
  requestId: string;
  scopeHash: string;
  status: 'active' | 'withdrawn';
  simulated: boolean;
  recordedBy: string;
  createdAt: Date;
}

/** Newest per business, still active, unexpired, and given for the current scope. Input is in insertion order. */
export function currentQuotes(quotes: readonly Quote[], scopeHash: string, now: Date): Quote[] {
  const latest = new Map(quotes.map((q) => [q.businessId, q]));
  return [...latest.values()].filter((q) => q.status === 'active' && q.expiresAt > now && q.scopeHash === scopeHash);
}

/** What a purchase approval binds to: exact provider, scope, total, terms and quote version. */
export const quoteHash = (q: Quote): string =>
  hashRequest({
    id: q.id,
    businessId: q.businessId,
    scopeHash: q.scopeHash,
    totalPaise: q.totalPaise,
    taxIncluded: q.taxIncluded,
    includes: q.includes,
    availability: q.availability,
    warranty: q.warranty,
    cancellationTerms: q.cancellationTerms,
    paymentTiming: q.paymentTiming,
    expiresAt: q.expiresAt.toISOString(),
  });

export const withdrawQuoteInput = z.strictObject({ version, quoteId: z.uuid() });
export const purchaseApprovalInput = z.strictObject({
  version,
  quoteId: z.uuid(),
  quoteHash: z.string().length(64),
  channel: z.enum(['phone', 'in_person']),
  evidenceRef,
});
export const linkApprovalInput = z.strictObject({
  token: z.string().max(100),
  quoteId: z.uuid(),
  quoteHash: z.string().length(64),
  phoneLast4: z.string().regex(/^\d{4}$/),
  confirmed: z.literal(true),
});

const window = { appointmentStart: z.coerce.date(), appointmentEnd: z.coerce.date() };
export const bookingActionInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('confirm'),
    version,
    attemptId: z.uuid(),
    confirmedTotalPaise: paise,
    confirmerRole: z.enum(['owner', 'technician', 'staff']),
    customerDetailsShared: z.boolean(),
    ...window,
  }),
  z.strictObject({ action: z.literal('decline'), version, attemptId: z.uuid() }),
  z.strictObject({
    action: z.literal('reschedule'),
    version,
    attemptId: z.uuid(),
    customerAgreedRef: evidenceRef,
    ...window,
  }),
  z.strictObject({ action: z.literal('provider_informed'), version, attemptId: z.uuid() }),
]);
export type BookingAction = z.infer<typeof bookingActionInput>;

export const BOOKING_STATES = [
  'PENDING',
  'CONFIRMED',
  'DECLINED',
  'CANCEL_REQUESTED',
  'CANCELLED',
  'COMPLETED',
  'NOT_DELIVERED',
] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

export interface Booking {
  id: string;
  requestId: string;
  quoteId: string;
  businessId: string;
  approvalId: string;
  state: BookingState;
  simulated: boolean;
  appointmentStart: Date | null;
  appointmentEnd: Date | null;
  createdAt: Date;
}

export const closeoutInput = z.strictObject({
  version,
  outcome: z.enum(['completed', 'not_delivered']),
  /** Evidence that the customer confirmed the outcome. */
  customerEvidenceRef: evidenceRef,
  rating: z.int().min(1).max(5).nullish(),
  comment: z.string().trim().max(1000).nullish(),
});

export const CASE_CATEGORIES = ['quality', 'price_dispute', 'no_show', 'safety', 'privacy', 'other'] as const;
export const openCaseInput = z.strictObject({ category: z.enum(CASE_CATEGORIES), description: text(2000) });
export const resolveCaseInput = z.strictObject({ resolution: text(2000) });
export interface SupportCase {
  id: string;
  requestId: string;
  category: (typeof CASE_CATEGORIES)[number];
  description: string;
  state: 'OPEN' | 'RESOLVED';
  resolution: string | null;
  createdAt: Date;
}

export interface ApprovalLink {
  id: string;
  requestId: string;
  failedAttempts: number;
  approvedQuoteId: string | null;
}
export const MAX_LINK_ATTEMPTS = 5;

export interface FulfilmentRepository {
  addQuote(q: Omit<Quote, 'id' | 'createdAt'>): Promise<Quote>;
  quotes(requestId: string): Promise<Quote[]>;
  addBooking(b: Pick<Booking, 'requestId' | 'quoteId' | 'businessId' | 'approvalId' | 'simulated'>): Promise<Booking>;
  latestBooking(requestId: string): Promise<Booking | null>;
  updateBooking(
    id: string,
    change: Partial<Pick<Booking, 'state' | 'appointmentStart' | 'appointmentEnd'>>,
  ): Promise<void>;
  addBookingEvent(
    bookingId: string,
    e: { type: string; actorId: string; attemptId: string | null; evidenceRef: string | null },
  ): Promise<void>;
  /** Confirmed bookings whose appointment has ended without a recorded outcome. */
  followUpsDue(now: Date): Promise<string[]>;
  addCase(
    c: Pick<SupportCase, 'requestId' | 'category' | 'description'> & { openedBy: string },
  ): Promise<{ id: string }>;
  findCase(id: string): Promise<SupportCase | null>;
  cases(requestId: string): Promise<SupportCase[]>;
  resolveCase(id: string, resolution: string, resolvedBy: string): Promise<void>;
  addFeedback(f: { requestId: string; rating: number | null; comment: string | null }): Promise<void>;
  replaceApprovalLink(l: { requestId: string; tokenHash: string; expiresAt: Date; createdBy: string }): Promise<void>;
  /** Row lock, so attempts are counted one at a time. */
  lockApprovalLink(tokenHash: string, now: Date): Promise<ApprovalLink | null>;
  updateApprovalLink(
    id: string,
    change: Partial<Pick<ApprovalLink, 'failedAttempts' | 'approvedQuoteId'>>,
  ): Promise<void>;
}
