import {
  createCustomerInput,
  createCustomerService,
  createDiscoveryService,
  createRequestService,
  type RequestContext,
  type StaffRole,
} from '@rugo/core';
import { createSimulatedDiscovery } from '@rugo/adapters';
import { createDatabase, createUnitOfWork, schema } from '@rugo/db';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
const uow = createUnitOfWork(db);
const customers = createCustomerService(uow);
const requests = createRequestService(uow);
const simulated = createDiscoveryService(uow, createSimulatedDiscovery(true), true);
const live = createDiscoveryService(uow, null, false);

const staff: Record<string, string> = {};
const as = (role: StaffRole): RequestContext => ({
  actor: { type: 'staff', id: staff[role] ?? '', role },
  requestId: randomUUID(),
});
const key = () => randomUUID();
const evidence = { channel: 'phone', noticeVersion: 'draft-1', evidenceRef: 'call:t' } as const;
const requirements = {
  applianceType: 'split',
  issue: 'not_cooling',
  description: 'Asha says it is warm',
  locality: 'Baner',
  pinCode: '411045',
  preferredTime: 'Friday morning',
} as const;

beforeAll(async () => {
  for (const role of ['operator', 'supervisor', 'reviewer', 'admin'] as const) {
    const [row] = await db
      .insert(schema.staffUsers)
      .values({ name: role, email: `${randomUUID()}@example.test`, role })
      .returning();
    staff[role] = row?.id ?? '';
  }
});
afterAll(() => pool.end());

async function customer(contactConsent = true): Promise<string> {
  const purposes = ['service_delivery', ...(contactConsent ? ['provider_contact'] : [])];
  const input = createCustomerInput.parse({
    contact: { channel: 'phone', value: '9123456780' },
    consents: purposes.map((purpose) => ({ purpose, status: 'granted', ...evidence })),
  });
  return (await customers.create(as('operator'), input, key())).result.id;
}
const create = async (customerId: string) =>
  (
    await requests.create(
      as('operator'),
      { customerId, capabilityKey: 'ac_repair.pune', channel: 'phone', requirements },
      key(),
    )
  ).result;
const move = async (id: string, version: number, to: 'CLARIFYING' | 'READY' | 'SOURCING') =>
  (await requests.transition(as('operator'), id, { version, to }, key())).result;
const approve = async (id: string, version: number) =>
  (
    await requests.approveExecution(
      as('operator'),
      id,
      { version, feePaise: 0, channel: 'phone', evidenceRef: 'call:a' },
      key(),
    )
  ).result;

async function sourcing(customerId?: string) {
  const r = await create(customerId ?? (await customer()));
  const ready = await move(r.id, r.version, 'READY');
  const approved = await approve(r.id, ready.version);
  return move(r.id, approved.version, 'SOURCING');
}
async function addBusiness(): Promise<string> {
  return (
    await live.createBusiness(
      as('operator'),
      {
        name: 'Test Cooling',
        category: 'ac_repair',
        city: 'Pune',
        locality: 'Baner',
        phone: '9988776655',
        sourceKey: 'provider_direct',
        externalRef: key(),
      },
      key(),
    )
  ).result.id;
}
const attempt = (
  service: typeof live,
  requestId: string,
  businessId: string,
  outcome: 'reached' | 'no_answer' | 'opted_out' = 'reached',
) => service.recordAttempt(as('operator'), requestId, { businessId, outcome, purpose: 'enquiry' }, key());
const eventsOf = async (id: string) => (await requests.get(as('operator'), id)).events.map((e) => e.type);

describe('exit gate: intake to contacted', () => {
  it('runs end to end with a real provider and honest statuses', async () => {
    const r = await sourcing();
    const businessId = await addBusiness();
    await live.discover(as('operator'), r.id, key());
    const statusOf = async () =>
      (await requests.get(as('operator'), r.id)).candidates.find((c) => c.business.id === businessId)?.status;
    expect(await statusOf()).toBe('discovered');
    await attempt(live, r.id, businessId, 'no_answer');
    expect(await statusOf()).toBe('attempted');
    await attempt(live, r.id, businessId);
    expect(await statusOf()).toBe('contacted');
    expect(await eventsOf(r.id)).toEqual([
      'request.created',
      'request.state_changed',
      'request.execution_approved',
      'request.state_changed',
      'discovery.completed',
      'provider.contact_attempted',
      'provider.contact_attempted',
    ]);
  });

  it('labels simulated providers and never counts them for the customer', async () => {
    const r = await sourcing();
    const { result } = await simulated.discover(as('operator'), r.id, key());
    expect(result.simulated).toBe(3);
    const candidate = (await requests.get(as('operator'), r.id)).candidates.find((c) => c.business.simulated);
    await attempt(simulated, r.id, candidate?.business.id ?? '');
    const after = (await requests.get(as('operator'), r.id)).candidates.find(
      (c) => c.business.id === candidate?.business.id,
    );
    expect(after?.status).toBe('simulated_contact');
    const { token } = await requests.createStatusLink(as('operator'), r.id);
    const status = await requests.statusByToken(token);
    expect(status?.spokenTo).toBe(0);
    expect(status?.found).toBe(result.found - 3);
    await expect(
      simulated.recordVerification(
        as('admin'),
        candidate?.business.id ?? '',
        { level: 'contact_confirmed', status: 'granted', evidenceRef: 'x:1' },
        key(),
      ),
    ).rejects.toThrow('Simulated businesses cannot be verified');
  });

  it('hides and blocks simulated providers when simulation is off', async () => {
    const r = await sourcing();
    await simulated.discover(as('operator'), r.id, key());
    const candidate = (await requests.get(as('operator'), r.id)).candidates.find((c) => c.business.simulated);
    await expect(attempt(live, r.id, candidate?.business.id ?? '')).rejects.toMatchObject({
      code: 'NOT_PERMITTED_BY_POLICY',
    });
    const other = await sourcing();
    expect((await live.discover(as('operator'), other.id, key())).result.simulated).toBe(0);
    expect(() => createSimulatedDiscovery(false)).toThrow(/disabled/);
  });
});

describe('approval and consent', () => {
  it('requires provider_contact consent to approve', async () => {
    const r = await create(await customer(false));
    const ready = await move(r.id, r.version, 'READY');
    await expect(approve(r.id, ready.version)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
  });
  it('rejects a fee other than the current one', async () => {
    const r = await create(await customer());
    const ready = await move(r.id, r.version, 'READY');
    await expect(
      requests.approveExecution(
        as('operator'),
        r.id,
        { version: ready.version, feePaise: 100, channel: 'phone', evidenceRef: 'a:1' },
        key(),
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });
  it('invalidates approval when the scope changes, and blocks sourcing and contact', async () => {
    const r = await sourcing();
    const businessId = await addBusiness();
    await live.discover(as('operator'), r.id, key());
    const back = await move(r.id, r.version, 'CLARIFYING');
    await requests.updateRequirements(
      as('operator'),
      r.id,
      { version: back.version, requirements: { ...requirements, issue: 'noise' } },
      key(),
    );
    expect((await requests.get(as('operator'), r.id)).approvalValid).toBe(false);
    // Force the state to prove the approval check, not only the state machine, is what blocks.
    await db.update(schema.serviceRequests).set({ state: 'SOURCING' }).where(eq(schema.serviceRequests.id, r.id));
    await expect(attempt(live, r.id, businessId)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    const [row] = await db
      .update(schema.serviceRequests)
      .set({ state: 'EXECUTION_APPROVED' })
      .where(eq(schema.serviceRequests.id, r.id))
      .returning();
    await expect(move(r.id, row?.version ?? 0, 'SOURCING')).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
  });
  it('blocks contact as soon as consent is withdrawn', async () => {
    const customerId = await customer();
    const r = await sourcing(customerId);
    const businessId = await addBusiness();
    await live.discover(as('operator'), r.id, key());
    await customers.recordConsent(
      as('operator'),
      customerId,
      { purpose: 'provider_contact', status: 'withdrawn', ...evidence },
      key(),
    );
    await expect(attempt(live, r.id, businessId)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
  });
  it('blocks contact after a provider opts out, and drops it from later discovery', async () => {
    const r = await sourcing();
    const businessId = await addBusiness();
    await live.discover(as('operator'), r.id, key());
    await attempt(live, r.id, businessId, 'opted_out');
    await expect(attempt(live, r.id, businessId)).rejects.toMatchObject({ code: 'NOT_PERMITTED_BY_POLICY' });
    const other = await sourcing();
    await live.discover(as('operator'), other.id, key());
    expect((await requests.get(as('operator'), other.id)).candidates.some((c) => c.business.id === businessId)).toBe(
      false,
    );
  });
  it('refuses a business that was never a candidate', async () => {
    const r = await sourcing();
    const businessId = await addBusiness();
    await expect(attempt(live, r.id, businessId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('capability and source rules', () => {
  it('rejects unsupported services and areas', async () => {
    const customerId = await customer();
    const base = { customerId, capabilityKey: 'ac_repair.pune', channel: 'phone', requirements } as const;
    await expect(requests.create(as('operator'), { ...base, capabilityKey: 'hotel.goa' }, key())).rejects.toMatchObject(
      { code: 'UNSUPPORTED_REQUEST' },
    );
    await expect(
      requests.create(as('operator'), { ...base, requirements: { ...requirements, pinCode: '400001' } }, key()),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_REQUEST' });
  });
  it('stops work when the capability is disabled', async () => {
    const r = await sourcing();
    const set = (enabled: boolean) =>
      db.update(schema.capabilities).set({ enabled }).where(eq(schema.capabilities.key, 'ac_repair.pune'));
    await set(false);
    try {
      await expect(live.discover(as('operator'), r.id, key())).rejects.toMatchObject({ code: 'UNSUPPORTED_REQUEST' });
      await expect(create(await customer())).rejects.toMatchObject({ code: 'UNSUPPORTED_REQUEST' });
    } finally {
      await set(true);
    }
  });
  it('honours the uses a source permits', async () => {
    const r = await sourcing();
    const businessId = await addBusiness();
    await live.discover(as('operator'), r.id, key());
    const set = (permittedUses: string[]) =>
      db.update(schema.sources).set({ permittedUses }).where(eq(schema.sources.key, 'provider_direct'));
    await set(['store', 'display']);
    try {
      await expect(attempt(live, r.id, businessId)).rejects.toMatchObject({ code: 'NOT_PERMITTED_BY_POLICY' });
    } finally {
      await set(['store', 'display', 'contact']);
    }
  });
});

describe('roles and trust', () => {
  it('keeps reviewers read-only', async () => {
    const r = await create(await customer());
    const ctx = as('reviewer');
    expect((await requests.get(ctx, r.id)).request.id).toBe(r.id);
    expect(() => requests.transition(ctx, r.id, { version: 1, to: 'READY' }, key())).toThrow(/permission/);
    expect(() => requests.addNote(ctx, r.id, { body: 'x' }, key())).toThrow(/permission/);
    await expect(requests.createStatusLink(ctx, r.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(live.discover(ctx, r.id, key())).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(() =>
      live.recordAttempt(ctx, r.id, { businessId: r.id, outcome: 'reached', purpose: 'enquiry' }, key()),
    ).toThrow(/permission/);
    expect(() =>
      live.recordVerification(
        as('operator'),
        r.id,
        { level: 'contact_confirmed', status: 'granted', evidenceRef: 'a' },
        key(),
      ),
    ).toThrow(/permission/);
  });
  it('needs a real reached contact before granting trust', async () => {
    const r = await sourcing();
    const businessId = await addBusiness();
    const grant = () =>
      live.recordVerification(
        as('supervisor'),
        businessId,
        { level: 'contact_confirmed', status: 'granted', evidenceRef: 'call:9' },
        key(),
      );
    await expect(grant()).rejects.toMatchObject({ code: 'NOT_PERMITTED_BY_POLICY' });
    await live.discover(as('operator'), r.id, key());
    await attempt(live, r.id, businessId, 'no_answer');
    await expect(grant()).rejects.toMatchObject({ code: 'NOT_PERMITTED_BY_POLICY' });
    await attempt(live, r.id, businessId);
    await grant();
    const found = (await live.listBusinesses(as('reviewer'))).find((b) => b.id === businessId);
    expect(found?.trust).toBe('contact_confirmed');
  });
});

describe('concurrency and idempotency', () => {
  it('lets one of two operators win on the same version', async () => {
    const r = await create(await customer());
    const results = await Promise.allSettled([move(r.id, r.version, 'READY'), move(r.id, r.version, 'CLARIFYING')]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((x) => x.status === 'rejected')).toMatchObject({ reason: { code: 'VERSION_CONFLICT' } });
  });
  it('replays an attempt instead of recording it twice', async () => {
    const r = await sourcing();
    const businessId = await addBusiness();
    await live.discover(as('operator'), r.id, key());
    const k = key();
    const input = { businessId, outcome: 'reached', purpose: 'enquiry' } as const;
    const first = await live.recordAttempt(as('operator'), r.id, input, k);
    const second = await live.recordAttempt(as('operator'), r.id, input, k);
    expect(second).toEqual({ result: first.result, replayed: true });
    const rows = await db
      .select()
      .from(schema.providerContactAttempts)
      .where(eq(schema.providerContactAttempts.requestId, r.id));
    expect(rows).toHaveLength(1);
  });
  it('survives concurrent discovery of the same source records', async () => {
    const [a, b] = [await sourcing(), await sourcing()];
    await Promise.all([
      simulated.discover(as('operator'), a.id, key()),
      simulated.discover(as('operator'), b.id, key()),
    ]);
    expect(await db.$count(schema.businesses, eq(schema.businesses.simulated, true))).toBe(3);
  });
});

describe('customer status link', () => {
  it('stores only a hash, replaces older links, expires, and reveals no personal data', async () => {
    const r = await create(await customer());
    const first = await requests.createStatusLink(as('operator'), r.id);
    const second = await requests.createStatusLink(as('operator'), r.id);
    expect(await requests.statusByToken(first.token)).toBeNull();
    const status = await requests.statusByToken(second.token);
    expect(status?.reference).toBe(r.reference);
    expect(JSON.stringify(status)).not.toMatch(/Asha|9123456780|Baner|411045/);
    expect(await requests.statusByToken(second.token, new Date(Date.now() + 8 * 86_400_000))).toBeNull();
    for (const bad of ['', 'x', 'A'.repeat(43), "' or 1=1"]) expect(await requests.statusByToken(bad)).toBeNull();
    const { rows } = await pool.query('select string_agg(x::text, $1) dump from status_links x', [' ']);
    expect(String(rows[0].dump)).not.toContain(second.token);
  });
});

describe('privacy', () => {
  it('keeps personal data out of append-only, outbox and idempotency records', async () => {
    for (const table of [
      'task_events',
      'approvals',
      'provider_contact_attempts',
      'verification_events',
      'audit_events',
      'outbox',
      'idempotency_keys',
    ]) {
      const { rows } = await pool.query(`select string_agg(x::text, ' ') as dump from ${table} x`);
      expect(String(rows[0].dump)).not.toMatch(/Asha|9123456780|9988776655|Baner/);
    }
  });
  it('finds a returning number without revealing who it is', async () => {
    const id = await customer();
    expect((await customers.lookup(as('operator'), '+91 91234 56780')).ids.length).toBeGreaterThan(0);
    expect(Object.keys(await customers.lookup(as('operator'), '9123456780'))).toEqual(['ids']);
    expect(id).toBeTruthy();
  });
});
