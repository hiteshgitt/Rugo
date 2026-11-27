import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { Repositories, SafeMetadata, UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';
import { currentConsents } from '../consent/consent';
import { CONSENT_PURPOSES } from '../consent/consent';

const evidence = z.string().regex(/^[A-Za-z][A-Za-z0-9:_-]{0,99}$/);
export const openPrivacyInput = z.strictObject({
  kind: z.enum(['access', 'correction', 'erasure']),
  /** How identity was checked. A matching number alone is not enough. */
  identityEvidenceRef: evidence,
});
export const correctionInput = z.strictObject({
  displayName: z.string().trim().min(1).max(120).nullable(),
  preferredLanguage: z.enum(['mr', 'hi', 'en']),
  city: z.string().trim().min(1).max(80).nullable(),
  pinCode: z
    .string()
    .regex(/^[1-9]\d{5}$/)
    .nullable(),
});
export const rejectPrivacyInput = z.strictObject({
  reason: z.enum(['identity_not_verified', 'active_request', 'withdrawn', 'duplicate']),
});

export interface PrivacyRequest {
  id: string;
  customerId: string;
  kind: 'access' | 'correction' | 'erasure';
  state: 'OPEN' | 'COMPLETED' | 'REJECTED';
  reason: string | null;
  identityEvidenceRef: string;
  openedBy: string;
  createdAt: Date;
  closedAt: Date | null;
}

export interface PrivacyRepository {
  open(p: Pick<PrivacyRequest, 'customerId' | 'kind' | 'identityEvidenceRef' | 'openedBy'>): Promise<{ id: string }>;
  lock(id: string): Promise<PrivacyRequest | null>;
  list(): Promise<PrivacyRequest[]>;
  close(id: string, state: 'COMPLETED' | 'REJECTED', reason: string | null): Promise<void>;
  correct(customerId: string, change: z.infer<typeof correctionInput>): Promise<void>;
  /** Everything held about a customer, as plain data. */
  export(customerId: string): Promise<Record<string, unknown>>;
  /** Requests, bookings and cases that must finish first. */
  blockers(customerId: string): Promise<number>;
  /** Removes personal data; keeps ids and evidence records that hold none. */
  erase(customerId: string): Promise<void>;
}

export function createPrivacyService(uow: UnitOfWork) {
  const audit = (
    repos: Repositories,
    ctx: RequestContext,
    action: string,
    objectId: string,
    metadata: SafeMetadata = {},
  ) =>
    repos.audit.append({
      actorType: ctx.actor.type,
      actorId: ctx.actor.id,
      action,
      objectType: 'privacy_request',
      objectId,
      requestId: ctx.requestId,
      metadata,
    });

  async function lockOpen(repos: Repositories, id: string, kind?: PrivacyRequest['kind']): Promise<PrivacyRequest> {
    const p = await repos.privacy.lock(id);
    if (!p) throw new AppError('NOT_FOUND', 'Privacy request not found');
    if (p.state !== 'OPEN' || (kind && p.kind !== kind))
      throw new AppError('INVALID_TRANSITION', 'This privacy request does not allow that');
    return p;
  }

  const ownCustomer = (ctx: RequestContext) => {
    if (ctx.actor.type !== 'customer') throw new AppError('FORBIDDEN', 'Customers only');
    return ctx.actor.id;
  };

  return {
    open(ctx: RequestContext, customerId: string, input: z.infer<typeof openPrivacyInput>, key: string | null) {
      assertCan(ctx.actor, 'request:write');
      return runIdempotent(
        uow,
        { scope: `privacy.open:${ctx.actor.id}:${customerId}`, key, request: input },
        async (repos) => {
          const customer = await repos.customers.findById(customerId);
          if (customer?.status !== 'active') throw new AppError('NOT_FOUND', 'Customer not found');
          const opened = await repos.privacy.open({ customerId, ...input, openedBy: ctx.actor.id });
          await audit(repos, ctx, 'privacy.opened', opened.id, { kind: input.kind });
          return opened;
        },
      );
    },

    /**
     * The signed-in app customer downloads their own data at once. They proved their number with a one-time code,
     * so the request is opened, answered and closed together, and kept as evidence. Not idempotency-keyed: the
     * response is personal data and must not be stored again.
     */
    async exportForCustomer(ctx: RequestContext) {
      const customerId = ownCustomer(ctx);
      return uow.run(async (repos) => {
        const customer = await repos.customers.findById(customerId);
        if (customer?.status !== 'active') throw new AppError('NOT_FOUND', 'Account not found');
        const opened = await repos.privacy.open({
          customerId,
          kind: 'access',
          identityEvidenceRef: 'app-sign-in:otp',
          openedBy: `customer:${customerId}`,
        });
        const data = await repos.privacy.export(customerId);
        await repos.privacy.close(opened.id, 'COMPLETED', null);
        await audit(repos, ctx, 'privacy.exported', opened.id, { by: 'customer' });
        return data;
      });
    },

    /** The signed-in app customer asks for their account to be deleted. Staff carry it out, as for any erasure. */
    async requestErasureByCustomer(ctx: RequestContext) {
      const customerId = ownCustomer(ctx);
      return uow.run(async (repos) => {
        const customer = await repos.customers.findById(customerId);
        if (customer?.status !== 'active') throw new AppError('NOT_FOUND', 'Account not found');
        const open = (await repos.privacy.list()).find(
          (p) => p.customerId === customerId && p.kind === 'erasure' && p.state === 'OPEN',
        );
        if (open) return { id: open.id, alreadyRequested: true };
        const opened = await repos.privacy.open({
          customerId,
          kind: 'erasure',
          identityEvidenceRef: 'app-sign-in:otp',
          openedBy: `customer:${customerId}`,
        });
        await audit(repos, ctx, 'privacy.opened', opened.id, { kind: 'erasure', by: 'customer' });
        return { id: opened.id, alreadyRequested: false };
      });
    },

    /** The customer's own privacy requests, for the app. */
    async listForCustomer(ctx: RequestContext) {
      const customerId = ownCustomer(ctx);
      return uow.run(async (repos) =>
        (await repos.privacy.list())
          .filter((p) => p.customerId === customerId)
          .map(({ id, kind, state, createdAt, closedAt }) => ({ id, kind, state, createdAt, closedAt })),
      );
    },

    list(ctx: RequestContext) {
      assertCan(ctx.actor, 'privacy:manage');
      return uow.run((repos) => repos.privacy.list());
    },

    /** Not idempotency-keyed: the response is personal data and must not be stored again. */
    async export(ctx: RequestContext, id: string) {
      assertCan(ctx.actor, 'privacy:manage');
      return uow.run(async (repos) => {
        const p = await lockOpen(repos, id, 'access');
        const data = await repos.privacy.export(p.customerId);
        await audit(repos, ctx, 'privacy.exported', id);
        return data;
      });
    },

    correct(ctx: RequestContext, id: string, input: z.infer<typeof correctionInput>, key: string | null) {
      assertCan(ctx.actor, 'privacy:manage');
      return runIdempotent(
        uow,
        { scope: `privacy.correct:${ctx.actor.id}:${id}`, key, request: input },
        async (repos) => {
          const p = await lockOpen(repos, id, 'correction');
          await repos.privacy.correct(p.customerId, input);
          await repos.privacy.close(id, 'COMPLETED', null);
          await audit(repos, ctx, 'privacy.corrected', id);
          return { id };
        },
      );
    },

    /** Closes an access request once the export reached the customer. */
    complete(ctx: RequestContext, id: string, key: string | null) {
      assertCan(ctx.actor, 'privacy:manage');
      return runIdempotent(
        uow,
        { scope: `privacy.complete:${ctx.actor.id}:${id}`, key, request: {} },
        async (repos) => {
          await lockOpen(repos, id, 'access');
          await repos.privacy.close(id, 'COMPLETED', null);
          await audit(repos, ctx, 'privacy.completed', id);
          return { id };
        },
      );
    },

    reject(ctx: RequestContext, id: string, input: z.infer<typeof rejectPrivacyInput>, key: string | null) {
      assertCan(ctx.actor, 'privacy:manage');
      return runIdempotent(
        uow,
        { scope: `privacy.reject:${ctx.actor.id}:${id}`, key, request: input },
        async (repos) => {
          await lockOpen(repos, id);
          await repos.privacy.close(id, 'REJECTED', input.reason);
          await audit(repos, ctx, 'privacy.rejected', id, { reason: input.reason });
          return { id };
        },
      );
    },

    /** Irreversible. */
    erase(ctx: RequestContext, id: string, key: string | null) {
      assertCan(ctx.actor, 'privacy:manage');
      return runIdempotent(uow, { scope: `privacy.erase:${ctx.actor.id}:${id}`, key, request: {} }, async (repos) => {
        const p = await lockOpen(repos, id, 'erasure');
        await repos.customers.lock(p.customerId);
        if ((await repos.privacy.blockers(p.customerId)) > 0) {
          throw new AppError(
            'NOT_PERMITTED_BY_POLICY',
            'Close this customer’s open requests, bookings and cases first',
          );
        }
        const consents = currentConsents(await repos.consents.list(p.customerId));
        for (const purpose of CONSENT_PURPOSES) {
          if (consents[purpose] !== 'granted') continue;
          await repos.consents.append(p.customerId, {
            purpose,
            status: 'withdrawn',
            channel: 'in_person',
            noticeVersion: 'erasure',
            evidenceRef: `privacy:${id}`,
            recordedBy: ctx.actor.id,
          });
        }
        await repos.privacy.erase(p.customerId);
        await repos.privacy.close(id, 'COMPLETED', null);
        await audit(repos, ctx, 'privacy.erased', id);
        return { id };
      });
    },
  };
}
export type PrivacyService = ReturnType<typeof createPrivacyService>;
