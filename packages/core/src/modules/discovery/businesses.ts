import { z } from 'zod';

export const TRUST_LEVELS = ['contact_confirmed', 'identity_checked'] as const;
export type TrustLevel = (typeof TRUST_LEVELS)[number];
export type TrustStatus = 'discovered' | TrustLevel;

export const ATTEMPT_OUTCOMES = ['reached', 'no_answer', 'busy', 'wrong_number', 'refused', 'opted_out'] as const;
export type AttemptOutcome = (typeof ATTEMPT_OUTCOMES)[number];

/** Cancelling a booking must stay possible after consent is withdrawn, so it is a separate purpose. */
export const ATTEMPT_PURPOSES = ['enquiry', 'cancel_booking'] as const;
export type AttemptPurpose = (typeof ATTEMPT_PURPOSES)[number];

export interface Source {
  id: string;
  key: string;
  name: string;
  kind: 'first_party' | 'licensed' | 'simulated';
  termsRef: string;
  permittedUses: string[];
  enabled: boolean;
}

export interface Business {
  id: string;
  name: string;
  category: string;
  city: string;
  locality: string | null;
  phone: string;
  /** Always labelled, never presented as a real business. */
  simulated: boolean;
  doNotContact: boolean;
  trust: TrustStatus;
  source: {
    key: string;
    name: string;
    externalRef: string;
    retrievedAt: Date;
    permittedUses: string[];
    enabled: boolean;
  };
}

export interface ContactAttempt {
  id: string;
  outcome: AttemptOutcome;
  purpose: AttemptPurpose;
  simulated: boolean;
  staffId: string;
  occurredAt: Date;
}

export type ProviderStatus = 'discovered' | 'attempted' | 'contacted' | 'simulated_contact';

/** "Contacted" requires a recorded, non-simulated attempt that reached the business. */
export function providerStatus(
  business: Pick<Business, 'simulated'>,
  attempts: readonly Pick<ContactAttempt, 'outcome' | 'simulated'>[],
): ProviderStatus {
  if (!attempts.length) return 'discovered';
  const reached = attempts.filter((a) => ['reached', 'refused', 'opted_out'].includes(a.outcome));
  if (!reached.length) return 'attempted';
  return business.simulated || reached.every((a) => a.simulated) ? 'simulated_contact' : 'contacted';
}

export const createBusinessInput = z.strictObject({
  name: z.string().trim().min(2).max(120),
  category: z.string().regex(/^[a-z_]{2,40}$/),
  city: z.string().trim().min(2).max(80),
  locality: z.string().trim().min(2).max(80).nullish(),
  phone: z.string().max(32),
  sourceKey: z.string().max(60),
  externalRef: z.string().regex(/^[A-Za-z0-9:._-]{1,120}$/),
});
export type CreateBusinessInput = z.infer<typeof createBusinessInput>;

export const contactAttemptInput = z.strictObject({
  businessId: z.uuid(),
  outcome: z.enum(ATTEMPT_OUTCOMES),
  purpose: z.enum(ATTEMPT_PURPOSES).default('enquiry'),
});
export const verificationInput = z.strictObject({
  level: z.enum(TRUST_LEVELS),
  status: z.enum(['granted', 'revoked']),
  evidenceRef: z.string().regex(/^[A-Za-z][A-Za-z0-9:_-]{0,99}$/),
});

/** Highest level whose latest event is a grant. Events must be in insertion order. */
export function trustStatus(events: readonly { level: TrustLevel; status: 'granted' | 'revoked' }[]): TrustStatus {
  const latest = new Map(events.map((e) => [e.level, e.status]));
  return [...TRUST_LEVELS].reverse().find((level) => latest.get(level) === 'granted') ?? 'discovered';
}

export interface DiscoveredBusiness {
  name: string;
  category: string;
  city: string;
  locality: string | null;
  phone: string;
  externalRef: string;
}

/** Outbound port. Adapters name the registered source whose terms cover their results. */
export interface ProviderDiscovery {
  readonly sourceKey: string;
  search(query: { category: string; city: string; pinCode: string }): Promise<DiscoveredBusiness[]>;
}

export interface BusinessRepository {
  findSource(key: string): Promise<Source | null>;
  /** Inserts, or refreshes the source record when (source, externalRef) exists. */
  upsert(
    business: DiscoveredBusiness & { simulated: boolean },
    sourceId: string,
  ): Promise<{ id: string; created: boolean }>;
  search(filter: { category?: string; city?: string }): Promise<Business[]>;
  lock(id: string): Promise<Business | null>;
  setDoNotContact(id: string): Promise<void>;
  addCandidate(requestId: string, businessId: string): Promise<void>;
  candidates(requestId: string): Promise<{ business: Business; discoveredAt: Date; attempts: ContactAttempt[] }[]>;
  addAttempt(
    requestId: string,
    a: { businessId: string; outcome: AttemptOutcome; purpose: AttemptPurpose; simulated: boolean; staffId: string },
  ): Promise<{ id: string }>;
  hasRealContact(businessId: string): Promise<boolean>;
  addVerification(
    businessId: string,
    v: z.infer<typeof verificationInput> & { staffId: string },
  ): Promise<{ id: string }>;
}
