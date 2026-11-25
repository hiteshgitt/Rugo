import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { Repositories, SafeMetadata, UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';
import {
  consentInput,
  currentConsents,
  PROFILE_PURPOSE,
  type ConsentEvent,
  type ConsentInput,
} from '../consent/consent';
import { normalizeIndianMobile } from './phone';

export const CONTACT_CHANNELS = ['phone', 'whatsapp'] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export interface CustomerContact {
  id: string;
  channel: ContactChannel;
  normalized: string;
  /** Null until verified. A caller ID match never sets this. */
  verifiedAt: Date | null;
}

export interface Customer {
  id: string;
  displayName: string | null;
  preferredLanguage: 'mr' | 'hi' | 'en';
  city: string | null;
  pinCode: string | null;
  status: 'active' | 'erased';
  createdAt: Date;
  contacts: CustomerContact[];
}

export const createCustomerInput = z.strictObject({
  displayName: z.string().trim().min(1).max(120).nullish(),
  preferredLanguage: z.enum(['mr', 'hi', 'en']).default('en'),
  city: z.string().trim().min(1).max(80).nullish(),
  pinCode: z
    .string()
    .regex(/^[1-9]\d{5}$/)
    .nullish(),
  contact: z.strictObject({ channel: z.enum(CONTACT_CHANNELS), value: z.string().max(32) }),
  consents: z.array(consentInput).min(1).max(10),
});
export type CreateCustomerInput = z.infer<typeof createCustomerInput>;

export const customerId = z.uuid();

export function createCustomerService(uow: UnitOfWork) {
  async function audit(
    repos: Repositories,
    ctx: RequestContext,
    action: string,
    objectId: string,
    metadata: SafeMetadata = {},
  ) {
    await repos.audit.append({
      actorType: ctx.actor.type,
      actorId: ctx.actor.id,
      action,
      objectType: 'customer',
      objectId,
      requestId: ctx.requestId,
      metadata,
    });
  }

  async function recordConsentIn(repos: Repositories, ctx: RequestContext, id: string, input: ConsentInput) {
    const event = await repos.consents.append(id, { ...input, recordedBy: ctx.actor.id });
    await audit(repos, ctx, `consent.${input.status}`, id, { consentId: event.id, purpose: input.purpose });
    return event;
  }

  return {
    async create(ctx: RequestContext, input: CreateCustomerInput, idempotencyKey: string | null) {
      assertCan(ctx.actor, 'customer:create');
      assertCan(ctx.actor, 'consent:record');
      const granted = input.consents.some((c) => c.purpose === PROFILE_PURPOSE && c.status === 'granted');
      const unique = new Set(input.consents.map((c) => c.purpose)).size === input.consents.length;
      if (!unique) throw new AppError('VALIDATION_FAILED', 'Each consent purpose may appear once');
      if (!granted) {
        throw new AppError('CONSENT_REQUIRED', `Consent for ${PROFILE_PURPOSE} is required before storing a profile`);
      }
      const normalized = normalizeIndianMobile(input.contact.value);

      return runIdempotent(
        uow,
        { scope: `customer.create:${ctx.actor.id}`, key: idempotencyKey, request: input },
        async (repos) => {
          const { id } = await repos.customers.insert({
            displayName: input.displayName ?? null,
            preferredLanguage: input.preferredLanguage,
            city: input.city ?? null,
            pinCode: input.pinCode ?? null,
          });
          for (const consent of input.consents) await recordConsentIn(repos, ctx, id, consent);
          await repos.customers.insertContact(id, { channel: input.contact.channel, normalized });
          await audit(repos, ctx, 'customer.created', id);
          await repos.outbox.add({ topic: 'customer.created', payload: { customerId: id } });
          return { id };
        },
      );
    },

    async get(ctx: RequestContext, id: string): Promise<Customer> {
      assertCan(ctx.actor, 'customer:read');
      return uow.run(async (repos) => {
        const customer = await repos.customers.findById(id);
        if (!customer) throw new AppError('NOT_FOUND', 'Customer not found');
        await audit(repos, ctx, 'customer.viewed', id);
        return customer;
      });
    },

    /** Finds possible matches for an operator. A match is not proof of identity. */
    async lookup(ctx: RequestContext, phone: string): Promise<{ ids: string[] }> {
      assertCan(ctx.actor, 'customer:read');
      const normalized = normalizeIndianMobile(phone);
      return uow.run(async (repos) => {
        const ids = await repos.customers.findIdsByContact(normalized);
        for (const id of ids) await audit(repos, ctx, 'customer.matched', id);
        return { ids };
      });
    },

    async recordConsent(ctx: RequestContext, id: string, input: ConsentInput, idempotencyKey: string | null) {
      assertCan(ctx.actor, 'consent:record');
      return runIdempotent(
        uow,
        { scope: `consent.record:${ctx.actor.id}:${id}`, key: idempotencyKey, request: input },
        async (repos) => {
          if (!(await repos.customers.lock(id))) throw new AppError('NOT_FOUND', 'Customer not found');
          if ((await repos.customers.findById(id))?.status !== 'active') {
            throw new AppError('NOT_FOUND', 'Customer not found');
          }
          const event = await recordConsentIn(repos, ctx, id, input);
          await repos.outbox.add({
            topic: `consent.${input.status}`,
            payload: { customerId: id, purpose: input.purpose },
          });
          return { id: event.id, purpose: event.purpose, status: event.status };
        },
      );
    },

    async listConsents(
      ctx: RequestContext,
      id: string,
    ): Promise<{ current: ReturnType<typeof currentConsents>; events: ConsentEvent[] }> {
      assertCan(ctx.actor, 'consent:read');
      return uow.run(async (repos) => {
        if (!(await repos.customers.findById(id))) throw new AppError('NOT_FOUND', 'Customer not found');
        const events = await repos.consents.list(id);
        await audit(repos, ctx, 'consent.viewed', id);
        return { current: currentConsents(events), events };
      });
    },
  };
}

export type CustomerService = ReturnType<typeof createCustomerService>;
