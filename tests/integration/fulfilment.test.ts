import {
  createCustomerAppService,
  createCustomerInput,
  createCustomerService,
  createDiscoveryService,
  createFulfilmentService,
  createPaymentService,
  createRequestService,
  ledgerBalance,
  type AttemptOutcome,
  type BookingAction,
  type PaymentProvider,
  type RequestContext,
  type StaffRole,
  type VerifiedPaymentEvent,
} from '@rugo/core';
import { createSimulatedDiscovery, createSimulatedPayments } from '@rugo/adapters';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
const HOUR = 3_600_000;
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const customers = createCustomerService(uow);
const requests = createRequestService(uow);
const discovery = createDiscoveryService(uow, null, false);
const simulatedDiscovery = createDiscoveryService(uow, createSimulatedDiscovery(true), true);
const live = createFulfilmentService(uow, false, clock);
const simulated = createFulfilmentService(uow, true, clock);

const ids: Record<string, string> = {};
const as = (role: StaffRole): RequestContext => ({
  actor: { type: 'staff', id: ids[role] ?? '', role },
  requestId: randomUUID(),
});
const op = () => as('operator');
const key = () => randomUUID();
const evidence = { channel: 'phone', noticeVersion: 'draft-1', evidenceRef: 'call:t' } as const;
const inHours = (h: number) => new Date(Date.now() + offset + h * HOUR);
const versionOf = async (id: string) => (await requests.get(op(), id)).request.version;
const stateOf = async (id: string) => (await requests.get(op(), id)).request.state;
const bookingOf = async (id: string) => (await live.overview(op(), id)).booking;

beforeAll(async () => {
  for (const role of ['operator', 'supervisor', 'reviewer'] as const) {
    const [row] = await db
      .insert(schema.staffUsers)
      .values({ name: role, email: `${randomUUID()}@example.test`, role })
      .returning();
    ids[role] = row?.id ?? '';
  }
});
beforeEach(() => void (offset = 0));
afterAll(() => pool.end());

async function setup(purposes = ['service_delivery', 'provider_contact']) {
  const input = createCustomerInput.parse({
    displayName: 'Meera Private',
    contact: { channel: 'phone', value: '9111122223' },
    consents: purposes.map((purpose) => ({ purpose, status: 'granted', ...evidence })),
  });
  const customerId = (await customers.create(op(), input, key())).result.id;
  const { result } = await requests.create(
    op(),
    {
      customerId,
      capabilityKey: 'ac_repair.pune',
      channel: 'phone',
      requirements: {
        applianceType: 'split',
        issue: 'noise',
        description: 'private words',
        locality: 'Aundh',
        pinCode: '411007',
        preferredTime: 'Friday',
      },
    },
    key(),
  );
  const id = result.id;
  await requests.transition(op(), id, { version: await versionOf(id), to: 'READY' }, key());
  await requests.approveExecution(
    op(),
    id,
    { version: await versionOf(id), feePaise: 0, channel: 'phone', evidenceRef: 'call:a' },
    key(),
  );
  await requests.transition(op(), id, { version: await versionOf(id), to: 'SOURCING' }, key());
  const business = await discovery.createBusiness(
    op(),
    {
      name: 'Cool Co',
      category: 'ac_repair',
      city: 'Pune',
      phone: '9222233334',
      sourceKey: 'provider_direct',
      externalRef: key(),
    },
    key(),
  );
  const businessId = business.result.id;
  await discovery.discover(op(), id, key());
  return { id, businessId, customerId };
}
const attempt = async (
  id: string,
  businessId: string,
  outcome: AttemptOutcome = 'reached',
  purpose: 'enquiry' | 'cancel_booking' = 'enquiry',
) => (await discovery.recordAttempt(op(), id, { businessId, outcome, purpose }, key())).result.id;
const terms = {
  totalPaise: 49_900,
  taxIncluded: true,
  includes: 'Visit and gas check',
  availability: 'Friday',
  warranty: '30 days',
  cancellationTerms: 'Free until noon',
  paymentTiming: 'after_service',
  confirmerRole: 'owner',
} as const;
const quote = async (id: string, businessId: string, attemptId: string, change: object = {}) =>
  (
    await live.addQuote(
      op(),
      id,
      { version: await versionOf(id), businessId, attemptId, ...terms, expiresAt: inHours(24), ...change },
      key(),
    )
  ).result.id;
async function options(purposes?: string[]) {
  const s = await setup(purposes);
  const attemptId = await attempt(s.id, s.businessId);
  const quoteId = await quote(s.id, s.businessId, attemptId);
  await requests.transition(op(), s.id, { version: await versionOf(s.id), to: 'OPTIONS_READY' }, key());
  return { ...s, attemptId, quoteId };
}
const hashOf = async (id: string, quoteId: string) =>
  (await live.overview(op(), id)).quotes.find((q) => q.id === quoteId)?.hash ?? '';
const approve = async (id: string, quoteId: string, hash?: string) =>
  live.recordPurchaseApproval(
    op(),
    id,
    {
      version: await versionOf(id),
      quoteId,
      quoteHash: hash ?? (await hashOf(id, quoteId)),
      channel: 'phone',
      evidenceRef: 'call:b',
    },
    key(),
  );
async function approved(purposes?: string[]) {
  const s = await options(purposes);
  await approve(s.id, s.quoteId);
  return s;
}
type Confirm = Extract<BookingAction, { action: 'confirm' }>;
const confirm = async (id: string, attemptId: string, change: Partial<Confirm> = {}) =>
  live.bookingAction(
    op(),
    id,
    {
      action: 'confirm',
      version: await versionOf(id),
      attemptId,
      confirmedTotalPaise: terms.totalPaise,
      confirmerRole: 'owner',
      customerDetailsShared: false,
      appointmentStart: inHours(4),
      appointmentEnd: inHours(6),
      ...change,
    },
    key(),
  );
async function booked(purposes?: string[]) {
  const s = await approved(purposes);
  await confirm(s.id, await attempt(s.id, s.businessId));
  return s;
}
const closeOut = async (id: string, outcome: 'completed' | 'not_delivered' = 'completed') =>
  live.closeOut(
    op(),
    id,
    {
      version: await versionOf(id),
      outcome,
      customerEvidenceRef: 'call:c',
      rating: 5,
      comment: 'Meera Private was happy',
    },
    key(),
  );
const policy = { code: 'NOT_PERMITTED_BY_POLICY' };
const badState = { code: 'INVALID_TRANSITION' };

describe('exit gate: quote to verified outcome', () => {
  it('keeps every step separate and evidenced', async () => {
    const s = await options();
    expect(await bookingOf(s.id)).toBeNull();
    await approve(s.id, s.quoteId);
    expect((await bookingOf(s.id))?.state).toBe('PENDING');
    expect(await stateOf(s.id)).toBe('PURCHASE_APPROVED');
    await confirm(s.id, await attempt(s.id, s.businessId));
    expect((await bookingOf(s.id))?.state).toBe('CONFIRMED');
    offset = 7 * HOUR;
    expect(await live.followUpsDue(op())).toContain(s.id);
    await closeOut(s.id);
    expect(await stateOf(s.id)).toBe('COMPLETED');
    expect(await live.followUpsDue(op())).not.toContain(s.id);
    const events = (await requests.get(op(), s.id)).events.map((e) => e.type);
    for (const type of [
      'request.execution_approved',
      'provider.contact_attempted',
      'quote.recorded',
      'purchase.approved',
      'booking.confirmed',
    ]) {
      expect(events).toContain(type);
    }
  });
});

describe('quotes', () => {
  it('need a contact that reached that provider', async () => {
    const s = await setup();
    const missed = await attempt(s.id, s.businessId, 'no_answer');
    await expect(quote(s.id, s.businessId, missed)).rejects.toMatchObject(policy);
    await expect(quote(s.id, s.businessId, randomUUID())).rejects.toMatchObject(policy);
    const other = await setup();
    const elsewhere = await attempt(other.id, other.businessId);
    await expect(quote(s.id, s.businessId, elsewhere)).rejects.toMatchObject(policy);
  });
  it('need recent evidence and a sensible expiry', async () => {
    const s = await setup();
    const a = await attempt(s.id, s.businessId);
    await expect(quote(s.id, s.businessId, a, { expiresAt: inHours(-1) })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(quote(s.id, s.businessId, a, { expiresAt: inHours(31 * 24) })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    offset = 25 * HOUR;
    await expect(quote(s.id, s.businessId, a)).rejects.toMatchObject(policy);
  });
  it('are required before options are ready', async () => {
    const s = await setup();
    await expect(
      requests.transition(op(), s.id, { version: await versionOf(s.id), to: 'OPTIONS_READY' }, key()),
    ).rejects.toMatchObject(badState);
  });
  it('stop being current after a scope change', async () => {
    const s = await options();
    await requests.transition(op(), s.id, { version: await versionOf(s.id), to: 'CLARIFYING' }, key());
    const { request } = await requests.get(op(), s.id);
    await requests.updateRequirements(
      op(),
      s.id,
      { version: request.version, requirements: { ...request.requirements, issue: 'water_leak' } },
      key(),
    );
    expect((await live.overview(op(), s.id)).quotes.every((q) => !q.current)).toBe(true);
  });
});

describe('purchase approval', () => {
  it('rejects an expired quote', async () => {
    const s = await options();
    const hash = await hashOf(s.id, s.quoteId);
    offset = 25 * HOUR;
    await expect(approve(s.id, s.quoteId, hash)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
  });
  it('rejects a replaced quote, a withdrawn quote and a different hash', async () => {
    const s = await options();
    await expect(approve(s.id, s.quoteId, '0'.repeat(64))).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    const old = await hashOf(s.id, s.quoteId);
    const second = await quote(s.id, s.businessId, s.attemptId, { totalPaise: 59_900 });
    await expect(approve(s.id, s.quoteId, old)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    await live.withdrawQuote(op(), s.id, { version: await versionOf(s.id), quoteId: second }, key());
    await expect(approve(s.id, second)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    expect(await bookingOf(s.id)).toBeNull();
  });
  it('rejects withdrawn consent and an opted-out provider', async () => {
    const a = await options();
    await customers.recordConsent(
      op(),
      a.customerId,
      { purpose: 'provider_contact', status: 'withdrawn', ...evidence },
      key(),
    );
    await expect(approve(a.id, a.quoteId)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    const b = await options();
    await attempt(b.id, b.businessId, 'opted_out');
    await expect(approve(b.id, b.quoteId)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
  });
  it('cannot happen twice', async () => {
    const s = await options();
    const hash = await hashOf(s.id, s.quoteId);
    const version = await versionOf(s.id);
    const input = { version, quoteId: s.quoteId, quoteHash: hash, channel: 'phone', evidenceRef: 'call:b' } as const;
    const results = await Promise.allSettled(
      [1, 2, 3].map(() => live.recordPurchaseApproval(op(), s.id, input, key())),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.$count(schema.bookings, eq(schema.bookings.requestId, s.id))).toBe(1);
  });
});

describe('customer approval link', () => {
  const open = async () => {
    const s = await options();
    const { token } = await live.createApprovalLink(op(), s.id);
    const view = await live.optionsByToken(token);
    const option = view?.options[0];
    return {
      ...s,
      token,
      view,
      input: {
        token,
        quoteId: option?.quoteId ?? '',
        quoteHash: option?.quoteHash ?? '',
        phoneLast4: '2223',
        confirmed: true as const,
      },
    };
  };
  it('shows terms without customer details or provider phone', async () => {
    const { view } = await open();
    expect(view?.options).toHaveLength(1);
    expect(JSON.stringify(view)).not.toMatch(/Meera|9111122223|9222233334|private words|Aundh|411007/);
  });
  it('approves once, repeats safely and is recorded as the customer', async () => {
    const { id, input } = await open();
    const results = await Promise.all([live.approveByLink(input, key()), live.approveByLink(input, key())]);
    expect(results[0]).toEqual(results[1]);
    expect(await db.$count(schema.bookings, eq(schema.bookings.requestId, id))).toBe(1);
    const event = (await requests.get(op(), id)).events.find((e) => e.type === 'purchase.approved');
    expect(event?.actorType).toBe('customer');
    await expect(live.approveByLink({ ...input, quoteId: randomUUID() }, key())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });
  it('locks after five wrong checks, even with the right digits', async () => {
    const { id, input, token } = await open();
    for (let i = 0; i < 5; i += 1) {
      await expect(live.approveByLink({ ...input, phoneLast4: '0000' }, key())).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    }
    await expect(live.approveByLink(input, key())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await live.optionsByToken(token)).toBeNull();
    expect(await bookingOf(id)).toBeNull();
  });
  it('rejects expired, replaced and forged links, and a changed price', async () => {
    const a = await open();
    offset = 25 * HOUR;
    await expect(live.approveByLink(a.input, key())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    offset = 0;
    const second = await live.createApprovalLink(op(), a.id);
    await expect(live.approveByLink(a.input, key())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(live.approveByLink({ ...a.input, token: 'x' }, key())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await quote(a.id, a.businessId, a.attemptId, { totalPaise: 99_900 });
    await expect(live.approveByLink({ ...a.input, token: second.token }, key())).rejects.toMatchObject({
      code: 'APPROVAL_REQUIRED',
    });
    const { rows } = await pool.query('select string_agg(x::text, $1) dump from approval_links x', [' ']);
    expect(String(rows[0].dump)).not.toContain(second.token);
  });
});

describe('booking', () => {
  it('needs a contact made after the approval', async () => {
    const s = await approved();
    await expect(confirm(s.id, s.attemptId)).rejects.toMatchObject(policy);
    await expect(confirm(s.id, await attempt(s.id, s.businessId, 'no_answer'))).rejects.toMatchObject(policy);
    expect(await stateOf(s.id)).toBe('PURCHASE_APPROVED');
  });
  it('rejects a changed price and a bad appointment', async () => {
    const s = await approved();
    const a = await attempt(s.id, s.businessId);
    await expect(confirm(s.id, a, { confirmedTotalPaise: 59_900 })).rejects.toMatchObject({
      code: 'APPROVAL_REQUIRED',
    });
    for (const [start, end] of [
      [-1, 1],
      [4, 3],
      [4, 40],
      [61 * 24, 61 * 24 + 1],
    ] as const) {
      await expect(
        confirm(s.id, a, { appointmentStart: inHours(start), appointmentEnd: inHours(end) }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
  });
  it('needs consent to share customer details', async () => {
    const s = await approved();
    const a = await attempt(s.id, s.businessId);
    await expect(confirm(s.id, a, { customerDetailsShared: true })).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    const t = await approved(['service_delivery', 'provider_contact', 'share_with_provider']);
    await confirm(t.id, await attempt(t.id, t.businessId), { customerDetailsShared: true });
    expect(await stateOf(t.id)).toBe('FULFILLING');
  });
  it('returns to options when the provider declines, and needs a new approval', async () => {
    const s = await approved();
    const a = await attempt(s.id, s.businessId, 'refused');
    await live.bookingAction(op(), s.id, { action: 'decline', version: await versionOf(s.id), attemptId: a }, key());
    expect(await stateOf(s.id)).toBe('OPTIONS_READY');
    expect((await bookingOf(s.id))?.state).toBe('DECLINED');
    await expect(approve(s.id, s.quoteId)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
  });
  it('reschedules only with a provider contact', async () => {
    const s = await booked();
    const action = async (attemptId: string) =>
      live.bookingAction(
        op(),
        s.id,
        {
          action: 'reschedule',
          version: await versionOf(s.id),
          attemptId,
          customerAgreedRef: 'call:d',
          appointmentStart: inHours(30),
          appointmentEnd: inHours(32),
        },
        key(),
      );
    await expect(action(randomUUID())).rejects.toMatchObject(policy);
    await action(await attempt(s.id, s.businessId));
    const booking = await bookingOf(s.id);
    expect(booking?.state).toBe('CONFIRMED');
    expect(booking?.appointmentStart?.getTime()).toBeGreaterThan(inHours(29).getTime());
  });
  it('cannot be moved to options by hand', async () => {
    const s = await approved();
    await expect(
      requests.transition(op(), s.id, { version: await versionOf(s.id), to: 'OPTIONS_READY' }, key()),
    ).rejects.toMatchObject(badState);
  });
  it('never counts a simulated provider as real', async () => {
    const s = await setup();
    await simulatedDiscovery.discover(op(), s.id, key());
    const fake = (await requests.get(op(), s.id)).candidates.find((c) => c.business.simulated)?.business.id ?? '';
    const a = (
      await simulatedDiscovery.recordAttempt(
        op(),
        s.id,
        { businessId: fake, outcome: 'reached', purpose: 'enquiry' },
        key(),
      )
    ).result.id;
    await expect(quote(s.id, fake, a)).rejects.toMatchObject(policy);
    const input = { version: await versionOf(s.id), businessId: fake, attemptId: a, ...terms, expiresAt: inHours(24) };
    const { result } = await simulated.addQuote(op(), s.id, input, key());
    const overview = await live.overview(op(), s.id);
    expect(overview.quotes.find((q) => q.id === result.id)).toMatchObject({ simulated: true, current: false });
  });
});

describe('cancellation', () => {
  const cancel = async (id: string) =>
    requests.transition(
      op(),
      id,
      { version: await versionOf(id), to: 'CANCELLED', reason: 'customer_cancelled' },
      key(),
    );
  it('releases an unconfirmed booking at once', async () => {
    const s = await approved();
    await cancel(s.id);
    expect((await bookingOf(s.id))?.state).toBe('CANCELLED');
  });
  it('keeps a confirmed booking open until the provider is told, even after consent is withdrawn', async () => {
    const s = await booked();
    const enquiry = await attempt(s.id, s.businessId);
    await customers.recordConsent(
      op(),
      s.customerId,
      { purpose: 'provider_contact', status: 'withdrawn', ...evidence },
      key(),
    );
    await cancel(s.id);
    expect((await bookingOf(s.id))?.state).toBe('CANCEL_REQUESTED');
    const inform = async (attemptId: string) =>
      live.bookingAction(op(), s.id, { action: 'provider_informed', version: await versionOf(s.id), attemptId }, key());
    await expect(inform(s.attemptId)).rejects.toMatchObject(policy);
    // A later enquiry call does not count as telling the provider about the cancellation.
    await expect(inform(enquiry)).rejects.toMatchObject(policy);
    await expect(attempt(s.id, s.businessId)).rejects.toMatchObject(badState);
    await inform(await attempt(s.id, s.businessId, 'reached', 'cancel_booking'));
    expect((await bookingOf(s.id))?.state).toBe('CANCELLED');
  });
  it('does not open a consent bypass for other requests', async () => {
    const s = await setup();
    await expect(attempt(s.id, s.businessId, 'reached', 'cancel_booking')).rejects.toMatchObject(badState);
  });
});

describe('closeout and support', () => {
  it('cannot complete before the appointment or without a confirmed booking', async () => {
    const s = await booked();
    await expect(closeOut(s.id)).rejects.toMatchObject(badState);
    const t = await approved();
    offset = 10 * HOUR;
    await expect(closeOut(t.id)).rejects.toMatchObject(badState);
  });
  it('records a service that was not delivered as failed', async () => {
    const s = await booked();
    offset = 7 * HOUR;
    await closeOut(s.id, 'not_delivered');
    expect((await requests.get(op(), s.id)).request).toMatchObject({
      state: 'FAILED',
      closeReason: 'service_not_delivered',
    });
  });
  it('pauses approval, confirmation and closeout while a case is open', async () => {
    const openCase = async (id: string) =>
      (await live.openCase(op(), id, { category: 'quality', description: 'Meera Private complained' }, key())).result
        .id;
    const a = await options();
    await openCase(a.id);
    await expect(approve(a.id, a.quoteId)).rejects.toMatchObject(policy);
    const b = await approved();
    const contact = await attempt(b.id, b.businessId);
    await openCase(b.id);
    await expect(confirm(b.id, contact)).rejects.toMatchObject(policy);
    const c = await booked();
    const caseId = await openCase(c.id);
    offset = 7 * HOUR;
    await expect(closeOut(c.id)).rejects.toMatchObject(policy);
    expect(() => live.resolveCase(op(), caseId, { resolution: 'fixed' }, key())).toThrow(/permission/);
    await live.resolveCase(as('supervisor'), caseId, { resolution: 'fixed' }, key());
    await expect(live.resolveCase(as('supervisor'), caseId, { resolution: 'again' }, key())).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await closeOut(c.id);
  });
  it('keeps reviewers read-only', async () => {
    const s = await options();
    const ctx = as('reviewer');
    expect((await live.overview(ctx, s.id)).quotes).toHaveLength(1);
    expect(() => live.openCase(ctx, s.id, { category: 'other', description: 'xx' }, key())).toThrow(/permission/);
    await expect(live.createApprovalLink(ctx, s.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('charges and payments (simulated provider only)', () => {
  const system: RequestContext = { actor: { type: 'system', id: 'test' }, requestId: 'test' };
  const provider = createSimulatedPayments(true, 'test-secret');
  const payments = createPaymentService(uow, provider);
  const hook = (event: VerifiedPaymentEvent, signature?: string) => {
    const body = JSON.stringify(event);
    return payments.handleWebhook(system, body, signature ?? provider.sign(body));
  };
  async function charged(feePaise = 5_000) {
    const s = await setup();
    await db.insert(schema.approvals).values({
      requestId: s.id,
      type: 'execution',
      scopeHash: 'x',
      feePaise,
      channel: 'phone',
      evidenceRef: 'call:z',
      recordedBy: 'test',
    });
    return { ...s, chargeId: (await payments.recordCharge(system, s.id)).id };
  }
  async function linked() {
    const s = await charged();
    const { paymentId } = await payments.issueLink(system, s.chargeId);
    const event = (
      kind: VerifiedPaymentEvent['kind'],
      change: Partial<VerifiedPaymentEvent> = {},
    ): VerifiedPaymentEvent => ({
      eventId: key(),
      providerRef: `sim_${paymentId}`,
      kind,
      amountPaise: 5_000,
      currency: 'INR',
      ...change,
    });
    return { ...s, paymentId, event };
  }
  const paymentState = async (id: string) =>
    (await db.select().from(schema.payments).where(eq(schema.payments.id, id)))[0]?.state;

  it('writes no charge for a free request, and one per approval', async () => {
    const s = await setup();
    await expect(payments.recordCharge(system, s.id)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    const c = await charged();
    await expect(payments.recordCharge(system, c.id)).rejects.toThrow();
  });
  it('reverses a charge once', async () => {
    const c = await charged();
    await payments.reverseCharge(system, c.chargeId, 'execution_failed');
    await expect(payments.reverseCharge(system, c.chargeId, 'execution_failed')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(ledgerBalance(await uow.run((r) => r.payments.ledger(c.id)))).toBe(0);
    await expect(payments.issueLink(system, c.chargeId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('is not paid when a link is issued, only after a verified event', async () => {
    const p = await linked();
    expect(await paymentState(p.paymentId)).toBe('LINK_ISSUED');
    await expect(hook(p.event('paid'), 'forged')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await paymentState(p.paymentId)).toBe('LINK_ISSUED');
    await hook(p.event('paid'));
    expect(await paymentState(p.paymentId)).toBe('PAID');
  });
  it('ignores duplicates, late failures and wrong amounts or currency', async () => {
    const p = await linked();
    for (const bad of [{ amountPaise: 1 }, { currency: 'USD' }])
      expect((await hook(p.event('paid', bad))).result).toBe('mismatch');
    expect(await paymentState(p.paymentId)).toBe('LINK_ISSUED');
    const paid = p.event('paid');
    const results = await Promise.all([hook(paid), hook(paid), hook(paid)]);
    expect(results.filter((r) => r.result === 'applied')).toHaveLength(1);
    expect((await hook(p.event('failed'))).result).toBe('ignored');
    expect(await paymentState(p.paymentId)).toBe('PAID');
    await expect(hook(p.event('paid', { providerRef: 'unknown' }))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('reuses one payment when link creation fails and is retried', async () => {
    const c = await charged();
    let calls = 0;
    const flaky: PaymentProvider = {
      ...provider,
      createLink: (input) => (++calls === 1 ? Promise.reject(new Error('timeout')) : provider.createLink(input)),
    };
    const service = createPaymentService(uow, flaky);
    await expect(service.issueLink(system, c.chargeId)).rejects.toThrow('timeout');
    await service.issueLink(system, c.chargeId);
    expect(await db.$count(schema.payments, eq(schema.payments.chargeId, c.chargeId))).toBe(1);
  });
  it('refunds no more than was paid, and only when verified', async () => {
    const p = await linked();
    await expect(payments.requestRefund(system, p.paymentId, 100)).rejects.toMatchObject(badState);
    await hook(p.event('paid'));
    await expect(payments.requestRefund(system, p.paymentId, 5_001)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const first = await payments.requestRefund(system, p.paymentId, 2_000);
    const second = await payments.requestRefund(system, p.paymentId, 3_000);
    await expect(payments.requestRefund(system, p.paymentId, 1)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await hook(p.event('refunded', { refundId: first.id, amountPaise: 2_000 }));
    expect(await paymentState(p.paymentId)).toBe('PAID');
    expect((await hook(p.event('refunded', { refundId: second.id, amountPaise: 1 }))).result).toBe('mismatch');
    await hook(p.event('refunded', { refundId: second.id, amountPaise: 3_000 }));
    expect(await paymentState(p.paymentId)).toBe('REFUNDED');
  });
  it('refuses staff and customers', async () => {
    await expect(payments.handleWebhook(op(), '{}', 'x')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      payments.requestRefund({ actor: { type: 'customer', id: 'c' }, requestId: 'r' }, key(), 1),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

it('keeps personal data out of append-only, outbox and idempotency records', async () => {
  for (const table of [
    'task_events',
    'approvals',
    'booking_events',
    'execution_charges',
    'payment_events',
    'audit_events',
    'outbox',
    'idempotency_keys',
  ]) {
    const { rows } = await pool.query(`select string_agg(x::text, ' ') as dump from ${table} x`);
    expect(String(rows[0].dump)).not.toMatch(/Meera|9111122223|9222233334|private words|Aundh/);
  }
});

describe('customer app', () => {
  const app = createCustomerAppService(uow);
  const customer = (id: string): RequestContext => ({ actor: { type: 'customer', id }, requestId: randomUUID() });

  it('shows a customer only their own requests, without staff notes or provider numbers', async () => {
    const mine = await options();
    const theirs = await options();
    const list = await app.myRequests(customer(mine.customerId));
    expect(list.map((r) => r.id)).toEqual([mine.id]);
    const detail = await app.myRequest(customer(mine.customerId), mine.id);
    expect(detail).toMatchObject({ state: 'OPTIONS_READY', category: 'ac_repair' });
    expect(JSON.stringify(detail)).not.toContain('9222233334');
    await expect(app.myRequest(customer(mine.customerId), theirs.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lets a customer approve a quote on their own request, once, with the usual checks', async () => {
    const s = await options();
    const ctx = customer(s.customerId);
    const view = await live.optionsForCustomer(ctx, s.id);
    const option = view.options[0];
    expect(option).toMatchObject({ quoteId: s.quoteId, businessName: 'Cool Co', totalPaise: 49_900 });
    expect(JSON.stringify(view)).not.toContain('9222233334');
    expect(view.approved).toBe(false);
    // A changed quote hash is refused.
    await expect(
      live.approveForCustomer(ctx, s.id, { quoteId: s.quoteId, quoteHash: 'f'.repeat(64) }, key()),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    const approvalKey = key();
    const input = { quoteId: s.quoteId, quoteHash: option?.quoteHash ?? '' };
    const first = await live.approveForCustomer(ctx, s.id, input, approvalKey);
    // The same tap repeated is a replay, not a second approval.
    expect((await live.approveForCustomer(ctx, s.id, input, approvalKey)).replayed).toBe(true);
    expect(first.result.reference).toBeTruthy();
    expect(await stateOf(s.id)).toBe('PURCHASE_APPROVED');
    expect((await live.optionsForCustomer(ctx, s.id)).approved).toBe(true);
    const approvals = await db.select().from(schema.approvals).where(eq(schema.approvals.requestId, s.id));
    expect(approvals.find((a) => a.type === 'purchase')).toMatchObject({ channel: 'app', recordedBy: s.customerId });
  });

  it("refuses to show or approve another customer's quotes, and staff cannot use the customer path", async () => {
    const s = await options();
    const other = await options();
    const ctx = customer(other.customerId);
    await expect(live.optionsForCustomer(ctx, s.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      live.approveForCustomer(ctx, s.id, { quoteId: s.quoteId, quoteHash: await hashOf(s.id, s.quoteId) }, key()),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(live.optionsForCustomer(op(), s.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await stateOf(s.id)).toBe('OPTIONS_READY');
  });

  it('refuses approval once the customer has withdrawn consent to provider contact', async () => {
    const s = await options();
    const ctx = customer(s.customerId);
    const view = await live.optionsForCustomer(ctx, s.id);
    await customers.recordConsent(
      op(),
      s.customerId,
      { purpose: 'provider_contact', status: 'withdrawn', ...evidence },
      key(),
    );
    await expect(
      live.approveForCustomer(ctx, s.id, { quoteId: s.quoteId, quoteHash: view.options[0]?.quoteHash ?? '' }, key()),
    ).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    expect(await stateOf(s.id)).toBe('OPTIONS_READY');
  });

  it('tells a customer about their own request in plain words, and nothing internal', async () => {
    const s = await options();
    const other = await options();
    const updates = await app.myUpdates(customer(s.customerId));
    expect(updates.every((u) => u.requestId === s.id)).toBe(true);
    expect(updates.map((u) => u.title).reverse()).toEqual([
      'We have your request',
      'We are finding providers for your request',
      'Options are ready: choose one',
    ]);
    expect(JSON.stringify(updates)).not.toMatch(/contact|quote|note|assign|9222233334/i);
    await live.approveForCustomer(
      customer(s.customerId),
      s.id,
      { quoteId: s.quoteId, quoteHash: await hashOf(s.id, s.quoteId) },
      key(),
    );
    expect((await app.myUpdates(customer(s.customerId)))[0]?.title).toBe(
      'You chose an option. We are arranging the visit',
    );
    expect((await app.myUpdates(customer(other.customerId))).every((u) => u.requestId === other.id)).toBe(true);
  });

  it('summarises the latest open request so Rugo can ask about it', async () => {
    const s = await options();
    const reference = (await requests.get(op(), s.id)).request.reference;
    expect(await app.recentSummary(customer(s.customerId))).toBe(
      `AC repair request ${reference}, status: options are ready: choose one`,
    );
  });

  it('lets a customer change their own name, language and PIN code, and nothing else', async () => {
    const s = await setup();
    const ctx = customer(s.customerId);
    const updated = await app.updateMe(ctx, { displayName: 'Meera', preferredLanguage: 'mr', pinCode: '411045' });
    expect(updated).toMatchObject({ displayName: 'Meera', preferredLanguage: 'mr', pinCode: '411045' });
    await expect(app.updateMe(ctx, { status: 'erased' })).rejects.toThrow();
    await expect(app.updateMe(ctx, { pinCode: '000000' })).rejects.toThrow();
  });
});
