import { z } from 'zod';

export const CONSENT_PURPOSES = [
  'service_delivery',
  'provider_contact',
  'share_with_provider',
  'messaging',
  'memory',
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];
/** Without this purpose no customer profile may be stored. */
export const PROFILE_PURPOSE: ConsentPurpose = 'service_delivery';

/** Evidence points at a record; it never contains the conversation or personal data. */
export const consentInput = z.strictObject({
  purpose: z.enum(CONSENT_PURPOSES),
  status: z.enum(['granted', 'withdrawn']),
  channel: z.enum(['phone', 'web', 'whatsapp', 'sms', 'in_person', 'app']),
  noticeVersion: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/),
  evidenceRef: z.string().regex(/^[A-Za-z][A-Za-z0-9:_-]{0,99}$/),
});
export type ConsentInput = z.infer<typeof consentInput>;

export interface ConsentEvent extends ConsentInput {
  id: string;
  recordedBy: string;
  occurredAt: Date;
}

/** Latest event per purpose wins. Events must be in insertion order. */
export function currentConsents(
  events: readonly ConsentEvent[],
): Partial<Record<ConsentPurpose, 'granted' | 'withdrawn'>> {
  const state: Partial<Record<ConsentPurpose, 'granted' | 'withdrawn'>> = {};
  for (const event of events) state[event.purpose] = event.status;
  return state;
}

export const hasConsent = (events: readonly ConsentEvent[], purpose: ConsentPurpose): boolean =>
  currentConsents(events)[purpose] === 'granted';
