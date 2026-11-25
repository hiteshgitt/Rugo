import { z } from 'zod';

export const MESSAGE_TEMPLATES = ['contact_verify', 'request_status'] as const;
export type MessageTemplate = (typeof MESSAGE_TEMPLATES)[number];
export const sendMessageInput = z.strictObject({
  template: z.enum(MESSAGE_TEMPLATES),
  channel: z.enum(['sms', 'whatsapp']),
});

export type MessageState = 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED' | 'SUPPRESSED';
export type SuppressReason =
  'no_consent' | 'opted_out' | 'not_verified' | 'no_contact' | 'no_provider' | 'switched_off';

/** The text is rendered at send time and never stored, because it can contain a link token. */
export interface Message {
  id: string;
  requestId: string;
  customerId: string;
  contactId: string;
  channel: 'sms' | 'whatsapp';
  template: MessageTemplate;
  state: MessageState;
  reason: string | null;
  simulated: boolean;
  createdAt: Date;
}

export interface MessageProvider {
  readonly name: string;
  readonly simulated: boolean;
  /** Must be idempotent on messageId. Accepting a message is not delivery. */
  send(input: {
    messageId: string;
    channel: 'sms' | 'whatsapp';
    to: string;
    text: string;
  }): Promise<{ providerRef: string }>;
  verifyReceipt(rawBody: string, signature: string): { providerRef: string; status: 'delivered' | 'failed' } | null;
}

export interface MessageRepository {
  add(m: Pick<Message, 'requestId' | 'customerId' | 'contactId' | 'channel' | 'template'>): Promise<{ id: string }>;
  lock(id: string): Promise<Message | null>;
  lockByRef(provider: string, providerRef: string): Promise<Message | null>;
  update(
    id: string,
    change: Partial<Pick<Message, 'state' | 'reason' | 'simulated'>> & { provider?: string; providerRef?: string },
  ): Promise<void>;
  list(requestId: string): Promise<Message[]>;
  countSince(contactId: string, since: Date): Promise<number>;
  optOut(normalized: string): Promise<void>;
  isOptedOut(normalized: string): Promise<boolean>;
  replaceVerification(v: { contactId: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  /** Consumes a live token and returns its contact. */
  consumeVerification(tokenHash: string, now: Date): Promise<string | null>;
  hasLiveVerification(tokenHash: string, now: Date): Promise<boolean>;
  /** False when another customer already holds this number as verified. */
  markVerified(contactId: string, now: Date): Promise<boolean>;
}
