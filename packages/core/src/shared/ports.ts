import type { ConsentEvent } from '../modules/consent/consent';
import type { AppAuthRepository } from '../modules/app-auth/app-auth';
import type { PriceRepository } from '../modules/prices/prices';
import type { ContactChannel, Customer, CustomerContact } from '../modules/identity/customers';
import type { BusinessRepository } from '../modules/discovery/businesses';
import type { CapabilityRepository, RequestRepository } from '../modules/requests/requests';
import type { FulfilmentRepository } from '../modules/fulfilment/model';
import type { PaymentRepository } from '../modules/payments/model';
import type { ConversationRepository } from '../modules/conversations/model';
import type { MessageRepository } from '../modules/messaging/model';
import type { ControlRepository } from '../modules/controls/controls';
import type { InsightRepository } from '../modules/insights/insights';
import type { PrivacyRepository } from '../modules/privacy/privacy';
import type { Actor } from './actor';
import type { IdempotencyRecord } from './idempotency';

/** Ids, enums and counts only. Personal data belongs in erasable tables (decision C9). */
export type SafeMetadata = Record<string, string | number | boolean | null>;

export interface AuditEvent {
  actorType: Actor['type'];
  actorId: string;
  action: string;
  objectType: string;
  objectId: string;
  requestId: string;
  metadata: SafeMetadata;
}

export interface OutboxMessage {
  topic: string;
  payload: SafeMetadata;
}

export interface CustomerRepository {
  insert(customer: Omit<Customer, 'id' | 'status' | 'createdAt' | 'contacts'>): Promise<{ id: string }>;
  insertContact(customerId: string, contact: { channel: ContactChannel; normalized: string }): Promise<CustomerContact>;
  findById(id: string): Promise<Customer | null>;
  findIdsByContact(normalized: string): Promise<string[]>;
  /** Serialises changes to one customer within the current transaction. */
  lock(id: string): Promise<boolean>;
  /** Profile fields a customer may change themselves. */
  update(
    id: string,
    change: { [K in 'displayName' | 'preferredLanguage' | 'city' | 'pinCode']?: Customer[K] | undefined },
  ): Promise<void>;
}

export interface ConsentRepository {
  append(customerId: string, event: Omit<ConsentEvent, 'id' | 'occurredAt'>): Promise<ConsentEvent>;
  list(customerId: string): Promise<ConsentEvent[]>;
}

export interface IdempotencyRepository {
  /** Returns true when this call owns the key; waits for a concurrent owner to finish. */
  claim(scope: string, key: string, requestHash: string): Promise<boolean>;
  find(scope: string, key: string): Promise<IdempotencyRecord | null>;
  complete(scope: string, key: string, response: unknown): Promise<void>;
}

export interface Repositories {
  customers: CustomerRepository;
  consents: ConsentRepository;
  requests: RequestRepository;
  capabilities: CapabilityRepository;
  businesses: BusinessRepository;
  fulfilment: FulfilmentRepository;
  payments: PaymentRepository;
  conversations: ConversationRepository;
  messages: MessageRepository;
  controls: ControlRepository;
  privacy: PrivacyRepository;
  insights: InsightRepository;
  audit: { append(event: AuditEvent): Promise<void> };
  outbox: { add(message: OutboxMessage): Promise<void> };
  idempotency: IdempotencyRepository;
  appAuth: AppAuthRepository;
  prices: PriceRepository;
}

/** Runs work in one database transaction: state, audit, outbox and idempotency commit together. */
export interface UnitOfWork {
  run<T>(work: (repos: Repositories) => Promise<T>): Promise<T>;
}
