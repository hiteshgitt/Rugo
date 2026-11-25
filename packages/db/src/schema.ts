import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true });
const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => ts('created_at').notNull().defaultNow();
const updatedAt = () => ts('updated_at').notNull().defaultNow();

// --- Staff authentication (managed by Better Auth) ---

export const staffUsers = pgTable(
  'staff_users',
  {
    id: id(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    role: text('role').notNull(),
    disabledAt: ts('disabled_at'),
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('staff_users_role', sql`${t.role} in ('admin','supervisor','operator','reviewer')`)],
);

const staffId = () =>
  uuid('user_id')
    .notNull()
    .references(() => staffUsers.id, { onDelete: 'cascade' });

export const staffSessions = pgTable(
  'staff_sessions',
  {
    id: id(),
    userId: staffId(),
    token: text('token').notNull().unique(),
    expiresAt: ts('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('staff_sessions_user').on(t.userId)],
);

export const staffAccounts = pgTable(
  'staff_accounts',
  {
    id: id(),
    userId: staffId(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: ts('access_token_expires_at'),
    refreshTokenExpiresAt: ts('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('staff_accounts_provider').on(t.providerId, t.accountId),
    index('staff_accounts_user').on(t.userId),
  ],
);

export const staffVerifications = pgTable(
  'staff_verifications',
  {
    id: id(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: ts('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('staff_verifications_identifier').on(t.identifier)],
);

export const staffTwoFactors = pgTable(
  'staff_two_factors',
  {
    id: id(),
    userId: staffId(),
    secret: text('secret').notNull(),
    backupCodes: text('backup_codes').notNull(),
    verified: boolean('verified').notNull().default(true),
    failedVerificationCount: integer('failed_verification_count').notNull().default(0),
    lockedUntil: ts('locked_until'),
  },
  (t) => [index('staff_two_factors_user').on(t.userId)],
);

export const authRateLimits = pgTable('auth_rate_limits', {
  id: id(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

// --- Customers (erasable personal data) ---

export const customers = pgTable(
  'customers',
  {
    id: id(),
    displayName: text('display_name'),
    preferredLanguage: text('preferred_language').notNull(),
    city: text('city'),
    pinCode: text('pin_code'),
    status: text('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('customers_language', sql`${t.preferredLanguage} in ('mr','hi','en')`),
    check('customers_status', sql`${t.status} in ('active','erased')`),
  ],
);

export const customerContacts = pgTable(
  'customer_contacts',
  {
    id: id(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    channel: text('channel').notNull(),
    normalized: text('normalized').notNull(),
    verifiedAt: ts('verified_at'),
    createdAt: createdAt(),
  },
  (t) => [
    check('customer_contacts_channel', sql`${t.channel} in ('phone','whatsapp')`),
    uniqueIndex('customer_contacts_per_customer').on(t.customerId, t.channel, t.normalized),
    // Numbers may be shared or recycled while unverified; only one customer can hold a verified one.
    uniqueIndex('customer_contacts_verified')
      .on(t.channel, t.normalized)
      .where(sql`${t.verifiedAt} is not null`),
  ],
);

// --- Append-only (enforced by triggers and grants) ---

export const consentRecords = pgTable(
  'consent_records',
  {
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().notNull(),
    id: id(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    purpose: text('purpose').notNull(),
    status: text('status').notNull(),
    channel: text('channel').notNull(),
    noticeVersion: text('notice_version').notNull(),
    evidenceRef: text('evidence_ref').notNull(),
    recordedBy: text('recorded_by').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    check('consent_records_status', sql`${t.status} in ('granted','withdrawn')`),
    index('consent_records_customer').on(t.customerId, t.seq),
  ],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().notNull(),
    id: id(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    objectType: text('object_type').notNull(),
    objectId: text('object_id').notNull(),
    requestId: text('request_id').notNull(),
    metadata: jsonb('metadata').notNull().default({}),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [index('audit_events_object').on(t.objectType, t.objectId), index('audit_events_actor').on(t.actorId)],
);

// --- Reliability ---

export const outbox = pgTable(
  'outbox',
  {
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    id: uuid('id').notNull().defaultRandom().unique(),
    topic: text('topic').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: createdAt(),
    dispatchedAt: ts('dispatched_at'),
  },
  (t) => [
    index('outbox_pending')
      .on(t.seq)
      .where(sql`${t.dispatchedAt} is null`),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    response: jsonb('response'),
    createdAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.key] }), index('idempotency_keys_expiry').on(t.expiresAt)],
);

// --- Phase 2: requests ---

const ref = (name: string, column: () => AnyPgColumn) => uuid(name).notNull().references(column);
const seq = () => bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().notNull();

export const capabilities = pgTable('capabilities', {
  id: id(),
  key: text('key').notNull().unique(),
  category: text('category').notNull(),
  city: text('city').notNull(),
  pinPrefix: text('pin_prefix').notNull(),
  enabled: boolean('enabled').notNull().default(false),
  allowDiscovery: boolean('allow_discovery').notNull().default(false),
  allowContact: boolean('allow_contact').notNull().default(false),
  executionFeePaise: integer('execution_fee_paise').notNull().default(0),
  createdAt: createdAt(),
});

export const serviceRequests = pgTable(
  'service_requests',
  {
    id: id(),
    reference: text('reference').notNull().unique(),
    customerId: ref('customer_id', () => customers.id),
    capabilityId: ref('capability_id', () => capabilities.id),
    channel: text('channel').notNull(),
    state: text('state').notNull().default('NEW'),
    closeReason: text('close_reason'),
    requirements: jsonb('requirements').notNull(),
    assignedTo: uuid('assigned_to').references(() => staffUsers.id, { onDelete: 'set null' }),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      'service_requests_state',
      sql`${t.state} in ('NEW','CLARIFYING','READY','EXECUTION_APPROVED','SOURCING','OPTIONS_READY','PURCHASE_APPROVED','FULFILLING','COMPLETED','CANCELLED','FAILED')`,
    ),
    check('service_requests_reason', sql`(${t.state} in ('CANCELLED','FAILED')) = (${t.closeReason} is not null)`),
    index('service_requests_queue').on(t.state, t.createdAt),
    index('service_requests_customer').on(t.customerId),
  ],
);

export const taskEvents = pgTable(
  'task_events',
  {
    seq: seq(),
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    type: text('type').notNull(),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    payload: jsonb('payload').notNull().default({}),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [index('task_events_request').on(t.requestId, t.seq)],
);

export const approvals = pgTable(
  'approvals',
  {
    seq: seq(),
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    type: text('type').notNull(),
    scopeHash: text('scope_hash').notNull(),
    feePaise: integer('fee_paise').notNull(),
    channel: text('channel').notNull(),
    evidenceRef: text('evidence_ref').notNull(),
    recordedBy: text('recorded_by').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    check('approvals_type', sql`${t.type} in ('execution')`),
    check('approvals_fee', sql`${t.feePaise} >= 0`),
    index('approvals_request').on(t.requestId, t.seq),
  ],
);

export const operatorNotes = pgTable(
  'operator_notes',
  {
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    body: text('body').notNull(),
    authorId: text('author_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('operator_notes_request').on(t.requestId)],
);

export const statusLinks = pgTable(
  'status_links',
  {
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('status_links_live')
      .on(t.requestId)
      .where(sql`${t.revokedAt} is null`),
  ],
);

// --- Phase 2: providers ---

export const sources = pgTable(
  'sources',
  {
    id: id(),
    key: text('key').notNull().unique(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    termsRef: text('terms_ref').notNull(),
    permittedUses: text('permitted_uses').array().notNull(),
    enabled: boolean('enabled').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [check('sources_kind', sql`${t.kind} in ('first_party','licensed','simulated')`)],
);

export const businesses = pgTable(
  'businesses',
  {
    id: id(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    city: text('city').notNull(),
    locality: text('locality'),
    phone: text('phone').notNull(),
    simulated: boolean('simulated').notNull().default(false),
    doNotContact: boolean('do_not_contact').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('businesses_search').on(t.category, t.city)],
);

export const businessSourceRecords = pgTable(
  'business_source_records',
  {
    id: id(),
    businessId: ref('business_id', () => businesses.id).unique(),
    sourceId: ref('source_id', () => sources.id),
    externalRef: text('external_ref').notNull(),
    retrievedAt: ts('retrieved_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('business_source_records_ref').on(t.sourceId, t.externalRef)],
);

export const requestCandidates = pgTable(
  'request_candidates',
  {
    requestId: ref('request_id', () => serviceRequests.id),
    businessId: ref('business_id', () => businesses.id),
    discoveredAt: ts('discovered_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.businessId] })],
);

export const providerContactAttempts = pgTable(
  'provider_contact_attempts',
  {
    seq: seq(),
    id: id(),
    requestId: uuid('request_id').notNull(),
    businessId: uuid('business_id').notNull(),
    outcome: text('outcome').notNull(),
    simulated: boolean('simulated').notNull(),
    staffId: text('staff_id').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      columns: [t.requestId, t.businessId],
      foreignColumns: [requestCandidates.requestId, requestCandidates.businessId],
      name: 'contact_attempt_candidate',
    }),
    check(
      'contact_attempt_outcome',
      sql`${t.outcome} in ('reached','no_answer','busy','wrong_number','refused','opted_out')`,
    ),
    index('contact_attempts_request').on(t.requestId, t.seq),
    index('contact_attempts_business').on(t.businessId),
  ],
);

export const verificationEvents = pgTable(
  'verification_events',
  {
    seq: seq(),
    id: id(),
    businessId: ref('business_id', () => businesses.id),
    level: text('level').notNull(),
    status: text('status').notNull(),
    evidenceRef: text('evidence_ref').notNull(),
    staffId: text('staff_id').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    check('verification_level', sql`${t.level} in ('contact_confirmed','identity_checked')`),
    check('verification_status', sql`${t.status} in ('granted','revoked')`),
    index('verification_events_business').on(t.businessId, t.seq),
  ],
);
