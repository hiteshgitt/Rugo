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

// --- Customer app sign-in (codes and tokens stored only as hashes) ---

export const customerSignInCodes = pgTable(
  'customer_sign_in_codes',
  {
    id: id(),
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    /**
     * 'code': Rugo sent the code and the caller types it. 'whatsapp': the caller sends the code to Rugo on WhatsApp.
     * 'telegram': the caller opens Rugo's Telegram bot and shares their Telegram number.
     */
    method: text('method').notNull().default('code'),
    /** When WhatsApp or Telegram proved the number. */
    provenAt: ts('proven_at'),
    /** Telegram: the user id of the Telegram account that opened this sign-in in the bot. */
    channelRef: text('channel_ref'),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: ts('expires_at').notNull(),
    consumedAt: ts('consumed_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('customer_sign_in_codes_phone').on(t.phone, t.createdAt),
    check('customer_sign_in_codes_attempts', sql`${t.attempts} between 0 and 10`),
    check('customer_sign_in_codes_method', sql`${t.method} in ('code', 'whatsapp', 'telegram')`),
    index('customer_sign_in_codes_channel_ref').on(t.channelRef),
  ],
);

export const customerSessions = pgTable(
  'customer_sessions',
  {
    id: id(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    tokenHash: text('token_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    lastSeenAt: ts('last_seen_at'),
    /** The phone's Expo push address while this sign-in is live, and how far its updates have been sent. */
    pushToken: text('push_token'),
    pushedUntil: ts('pushed_until'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('customer_sessions_token').on(t.tokenHash),
    index('customer_sessions_customer').on(t.customerId),
    index('customer_sessions_push')
      .on(t.pushToken)
      .where(sql`${t.pushToken} is not null`),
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

/** One row per use of something limited (a photo read, a list compared, a sign-in code sent). Purged after a day. */
export const rateHits = pgTable(
  'rate_hits',
  {
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    key: text('key').notNull(),
    at: ts('at').notNull().defaultNow(),
  },
  (t) => [index('rate_hits_key_at').on(t.key, t.at), index('rate_hits_at').on(t.at)],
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
    quoteId: uuid('quote_id').references((): AnyPgColumn => providerQuotes.id),
    scopeHash: text('scope_hash').notNull(),
    feePaise: integer('fee_paise').notNull(),
    channel: text('channel').notNull(),
    evidenceRef: text('evidence_ref').notNull(),
    recordedBy: text('recorded_by').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'approvals_type',
      sql`(${t.type} = 'execution' and ${t.quoteId} is null) or (${t.type} = 'purchase' and ${t.quoteId} is not null)`,
    ),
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
    purpose: text('purpose').notNull().default('enquiry'),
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
    check('contact_attempt_purpose', sql`${t.purpose} in ('enquiry','cancel_booking')`),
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

// --- Phase 3: quotes, bookings, support ---

export const providerQuotes = pgTable(
  'provider_quotes',
  {
    seq: seq(),
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    businessId: ref('business_id', () => businesses.id),
    attemptId: ref('attempt_id', () => providerContactAttempts.id),
    scopeHash: text('scope_hash').notNull(),
    status: text('status').notNull(),
    simulated: boolean('simulated').notNull(),
    totalPaise: integer('total_paise').notNull(),
    taxIncluded: boolean('tax_included').notNull(),
    includes: text('includes').notNull(),
    availability: text('availability').notNull(),
    warranty: text('warranty').notNull(),
    cancellationTerms: text('cancellation_terms').notNull(),
    paymentTiming: text('payment_timing').notNull(),
    confirmerRole: text('confirmer_role').notNull(),
    expiresAt: ts('expires_at').notNull(),
    recordedBy: text('recorded_by').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check('provider_quotes_status', sql`${t.status} in ('active','withdrawn')`),
    check('provider_quotes_total', sql`${t.totalPaise} > 0`),
    index('provider_quotes_request').on(t.requestId, t.seq),
  ],
);

export const bookings = pgTable(
  'bookings',
  {
    seq: seq(),
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    quoteId: ref('quote_id', () => providerQuotes.id),
    businessId: ref('business_id', () => businesses.id),
    approvalId: ref('approval_id', () => approvals.id).unique(),
    state: text('state').notNull().default('PENDING'),
    simulated: boolean('simulated').notNull(),
    appointmentStart: ts('appointment_start'),
    appointmentEnd: ts('appointment_end'),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'bookings_state',
      sql`${t.state} in ('PENDING','CONFIRMED','DECLINED','CANCEL_REQUESTED','CANCELLED','COMPLETED','NOT_DELIVERED')`,
    ),
    check(
      'bookings_window',
      sql`${t.state} not in ('CONFIRMED','COMPLETED') or (${t.appointmentStart} is not null and ${t.appointmentEnd} > ${t.appointmentStart})`,
    ),
    uniqueIndex('bookings_one_live')
      .on(t.requestId)
      .where(sql`${t.state} in ('PENDING','CONFIRMED')`),
  ],
);

export const bookingEvents = pgTable(
  'booking_events',
  {
    seq: seq(),
    id: id(),
    bookingId: ref('booking_id', () => bookings.id),
    type: text('type').notNull(),
    actorId: text('actor_id').notNull(),
    attemptId: uuid('attempt_id').references(() => providerContactAttempts.id),
    evidenceRef: text('evidence_ref'),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [index('booking_events_booking').on(t.bookingId, t.seq)],
);

export const supportCases = pgTable(
  'support_cases',
  {
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    category: text('category').notNull(),
    description: text('description').notNull(),
    state: text('state').notNull().default('OPEN'),
    resolution: text('resolution'),
    openedBy: text('opened_by').notNull(),
    resolvedBy: text('resolved_by'),
    createdAt: createdAt(),
    resolvedAt: ts('resolved_at'),
  },
  (t) => [
    check(
      'support_cases_state',
      sql`(${t.state} = 'OPEN' and ${t.resolution} is null) or (${t.state} = 'RESOLVED' and ${t.resolution} is not null)`,
    ),
    index('support_cases_request').on(t.requestId),
  ],
);

export const feedback = pgTable(
  'feedback',
  {
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id).unique(),
    rating: integer('rating'),
    comment: text('comment'),
    createdAt: createdAt(),
  },
  (t) => [check('feedback_rating', sql`${t.rating} between 1 and 5`)],
);

export const approvalLinks = pgTable(
  'approval_links',
  {
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    approvedQuoteId: uuid('approved_quote_id').references(() => providerQuotes.id),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('approval_links_live')
      .on(t.requestId)
      .where(sql`${t.revokedAt} is null`),
  ],
);

// --- Phase 3: execution-fee ledger and payments (no customer balance is held) ---

export const executionCharges = pgTable(
  'execution_charges',
  {
    seq: seq(),
    id: id(),
    kind: text('kind').notNull(),
    requestId: ref('request_id', () => serviceRequests.id),
    approvalId: uuid('approval_id')
      .references(() => approvals.id)
      .unique(),
    reversesId: uuid('reverses_id')
      .references((): AnyPgColumn => executionCharges.id)
      .unique(),
    amountPaise: integer('amount_paise').notNull(),
    reason: text('reason'),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    check('execution_charges_amount', sql`${t.amountPaise} > 0`),
    check(
      'execution_charges_kind',
      sql`(${t.kind} = 'charge' and ${t.approvalId} is not null and ${t.reversesId} is null) or (${t.kind} = 'reversal' and ${t.approvalId} is null and ${t.reversesId} is not null)`,
    ),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    chargeId: ref('charge_id', () => executionCharges.id).unique(),
    provider: text('provider').notNull(),
    providerRef: text('provider_ref'),
    amountPaise: integer('amount_paise').notNull(),
    state: text('state').notNull().default('CREATED'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      'payments_state',
      sql`${t.state} in ('CREATED','LINK_ISSUED','PENDING','PAID','FAILED','EXPIRED','REFUNDED')`,
    ),
    uniqueIndex('payments_provider_ref').on(t.provider, t.providerRef),
  ],
);

export const paymentEvents = pgTable(
  'payment_events',
  {
    seq: seq(),
    id: id(),
    paymentId: ref('payment_id', () => payments.id),
    provider: text('provider').notNull(),
    eventId: text('event_id').notNull(),
    kind: text('kind').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    result: text('result').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('payment_events_once').on(t.provider, t.eventId)],
);

export const refunds = pgTable(
  'refunds',
  {
    id: id(),
    paymentId: ref('payment_id', () => payments.id),
    amountPaise: integer('amount_paise').notNull(),
    state: text('state').notNull().default('PENDING'),
    createdAt: createdAt(),
  },
  (t) => [
    check('refunds_state', sql`${t.state} in ('PENDING','SUCCEEDED')`),
    check('refunds_amount', sql`${t.amountPaise} > 0`),
  ],
);

// --- Phase 4: conversations and messages (erasable) ---

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    channel: text('channel').notNull(),
    provider: text('provider').notNull(),
    sessionRef: text('session_ref').notNull(),
    state: text('state').notNull().default('ACTIVE'),
    consent: text('consent').notNull().default('pending'),
    consentTries: integer('consent_tries').notNull().default(0),
    caller: text('caller'),
    draft: jsonb('draft').notNull().default({}),
    /** What Rugo looked up on the call (prices, lists, hotels, places), for the caller's app. */
    found: jsonb('found').notNull().default({}),
    turnCount: integer('turn_count').notNull().default(0),
    handoffReason: text('handoff_reason'),
    assignedTo: uuid('assigned_to').references(() => staffUsers.id, { onDelete: 'set null' }),
    requestId: uuid('request_id').references(() => serviceRequests.id),
    version: integer('version').notNull().default(1),
    startedAt: ts('started_at').notNull().defaultNow(),
    endedAt: ts('ended_at'),
  },
  (t) => [
    uniqueIndex('conversations_session').on(t.provider, t.sessionRef),
    check('conversations_channel', sql`${t.channel} in ('phone','sms','whatsapp','app')`),
    check('conversations_state', sql`${t.state} in ('ACTIVE','HANDOFF','ENDED')`),
    check('conversations_consent', sql`${t.consent} in ('pending','given','declined')`),
    check('conversations_no_caller_without_consent', sql`${t.consent} = 'given' or ${t.caller} is null`),
  ],
);

export const conversationTurns = pgTable(
  'conversation_turns',
  {
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    conversationId: ref('conversation_id', () => conversations.id),
    role: text('role').notNull(),
    text: text('text').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('conversation_turns_conversation').on(t.conversationId, t.seq)],
);

/**
 * A caller's question for a business Rugo showed them ("do they deliver?"). Staff call the business and answer.
 * Only Google's place ID is kept from Places; the shop name is as said on the call.
 */
/** Businesses that asked Rugo's AI not to call again. Never phoned by the AI after that. */
export const businessOptOuts = pgTable('business_opt_outs', {
  placeId: text('place_id').primaryKey(),
  shop: text('shop').notNull(),
  createdAt: createdAt(),
});

export const shopQuestions = pgTable(
  'shop_questions',
  {
    id: id(),
    conversationId: ref('conversation_id', () => conversations.id),
    placeId: text('place_id').notNull(),
    shop: text('shop').notNull(),
    question: text('question').notNull(),
    status: text('status').notNull().default('open'),
    answer: text('answer'),
    answeredBy: uuid('answered_by').references(() => staffUsers.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    answeredAt: ts('answered_at'),
    /** What Rugo's AI heard when it phoned the business; staff confirm it before the customer sees it. */
    aiAnswer: jsonb('ai_answer'),
    /** The shop answered itself, on its own Rugo page. */
    answeredByLink: uuid('answered_by_link').references(() => shopLinks.id, { onDelete: 'set null' }),
    /** When the shop was told about the question (Telegram). */
    shopNotifiedAt: ts('shop_notified_at'),
    aiAttempts: integer('ai_attempts').notNull().default(0),
    aiCalledAt: ts('ai_called_at'),
    /** The customer's verdict on the answer: helpful, or wrong / out of date. Once. */
    rating: text('rating'),
    ratedAt: ts('rated_at'),
  },
  (t) => [
    index('shop_questions_conversation').on(t.conversationId),
    check('shop_questions_rating', sql`${t.rating} is null or ${t.rating} in ('helpful','wrong')`),
    index('shop_questions_open').on(t.status, t.createdAt),
    check('shop_questions_status', sql`${t.status} in ('open','answered','unreachable')`),
    check(
      'shop_questions_lengths',
      sql`length(${t.question}) <= 300 and length(${t.shop}) <= 120 and length(coalesce(${t.answer}, '')) <= 1000`,
    ),
    check('shop_questions_answered', sql`${t.status} = 'open' or ${t.answeredAt} is not null`),
  ],
);

/**
 * Rugo's own price book: every price it learns, from a shop that staff called or from an online store found by
 * search. It lets Rugo say what something usually costs near the caller, which no web search can.
 */
/** Private links shops use to send Rugo their prices. Only the token's hash is kept. */
export const shopLinks = pgTable(
  'shop_links',
  {
    id: id(),
    shop: text('shop').notNull(),
    area: text('area'),
    pinCode: text('pin_code').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdBy: uuid('created_by').references(() => staffUsers.id, { onDelete: 'set null' }),
    createdAt: ts('created_at').notNull().defaultNow(),
    revokedAt: ts('revoked_at'),
    lastUsedAt: ts('last_used_at'),
    /** The business on Google this link belongs to: its customer questions come to the shop's own page. */
    placeId: text('place_id'),
    /** Telegram chat the shop linked to get a message when a question arrives. */
    telegramChatId: text('telegram_chat_id'),
    /** Hash of the one-time code the shop sends the bot to link its chat. */
    telegramCodeHash: text('telegram_code_hash'),
    /** The language of the shop's page and its Telegram messages. */
    language: text('language').notNull().default('en'),
  },
  (t) => [
    uniqueIndex('shop_links_token').on(t.tokenHash),
    index('shop_links_place').on(t.placeId),
    check('shop_links_lengths', sql`length(${t.shop}) <= 120 and length(coalesce(${t.area}, '')) <= 80`),
    check('shop_links_pin', sql`${t.pinCode} ~ '^[1-9][0-9]{5}$'`),
    check('shop_links_language', sql`${t.language} in ('mr','hi','en')`),
  ],
);

export const priceQuotes = pgTable(
  'price_quotes',
  {
    id: id(),
    item: text('item').notNull(),
    pricePaise: integer('price_paise').notNull(),
    source: text('source').notNull(),
    seller: text('seller').notNull(),
    placeId: text('place_id'),
    url: text('url'),
    shopQuestionId: uuid('shop_question_id').references(() => shopQuestions.id, { onDelete: 'set null' }),
    pinCode: text('pin_code'),
    note: text('note'),
    recordedBy: uuid('recorded_by').references(() => staffUsers.id, { onDelete: 'set null' }),
    observedAt: ts('observed_at').notNull().defaultNow(),
    shopLinkId: uuid('shop_link_id').references(() => shopLinks.id, { onDelete: 'set null' }),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('price_quotes_observed').on(t.observedAt),
    index('price_quotes_shop_link').on(t.shopLinkId, t.observedAt),
    index('price_quotes_customer').on(t.customerId, t.observedAt),
    check('price_quotes_source', sql`${t.source} in ('shop','online','listed','bill')`),
    check('price_quotes_price', sql`${t.pricePaise} between 100 and 1000000000`),
    check(
      'price_quotes_lengths',
      sql`length(${t.item}) <= 160 and length(${t.seller}) <= 120 and length(coalesce(${t.note}, '')) <= 200`,
    ),
  ],
);

export const channelEvents = pgTable(
  'channel_events',
  {
    provider: text('provider').notNull(),
    eventId: text('event_id').notNull(),
    type: text('type').notNull(),
    receivedAt: ts('received_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.eventId] })],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    customerId: ref('customer_id', () => customers.id),
    contactId: ref('contact_id', () => customerContacts.id),
    channel: text('channel').notNull(),
    template: text('template').notNull(),
    state: text('state').notNull().default('QUEUED'),
    reason: text('reason'),
    simulated: boolean('simulated').notNull().default(false),
    provider: text('provider'),
    providerRef: text('provider_ref'),
    createdAt: createdAt(),
  },
  (t) => [
    check('messages_state', sql`${t.state} in ('QUEUED','SENT','DELIVERED','FAILED','SUPPRESSED')`),
    uniqueIndex('messages_provider_ref').on(t.provider, t.providerRef),
    index('messages_request').on(t.requestId),
    index('messages_contact').on(t.contactId, t.createdAt),
  ],
);

export const messageOptOuts = pgTable('message_opt_outs', {
  normalized: text('normalized').primaryKey(),
  createdAt: createdAt(),
});

export const contactVerifications = pgTable('contact_verifications', {
  id: id(),
  contactId: ref('contact_id', () => customerContacts.id).unique(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: ts('expires_at').notNull(),
  createdAt: createdAt(),
});

// --- Phase 5: controls, privacy, costs, monitoring ---

export const platformControls = pgTable('platform_controls', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').notNull(),
  dailyLimit: integer('daily_limit'),
  updatedAt: updatedAt(),
});

export const privacyRequests = pgTable(
  'privacy_requests',
  {
    id: id(),
    customerId: ref('customer_id', () => customers.id),
    kind: text('kind').notNull(),
    state: text('state').notNull().default('OPEN'),
    reason: text('reason'),
    identityEvidenceRef: text('identity_evidence_ref').notNull(),
    openedBy: text('opened_by').notNull(),
    createdAt: createdAt(),
    closedAt: ts('closed_at'),
  },
  (t) => [
    check('privacy_requests_kind', sql`${t.kind} in ('access','correction','erasure')`),
    check('privacy_requests_state', sql`(${t.state} = 'OPEN') = (${t.closedAt} is null)`),
    uniqueIndex('privacy_requests_one_open')
      .on(t.customerId, t.kind)
      .where(sql`${t.state} = 'OPEN'`),
  ],
);

export const taskCosts = pgTable(
  'task_costs',
  {
    seq: seq(),
    id: id(),
    requestId: ref('request_id', () => serviceRequests.id),
    kind: text('kind').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    minutes: integer('minutes').notNull(),
    evidenceRef: text('evidence_ref').notNull(),
    recordedBy: text('recorded_by').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [
    check('task_costs_amount', sql`${t.amountPaise} >= 0 and ${t.minutes} >= 0`),
    index('task_costs_request').on(t.requestId),
  ],
);

/**
 * Facts about how this deployment runs, for the pilot readiness page: what the worker has switched on, when the last
 * backup finished, and checklist items a person confirmed. Settings only, never secrets or personal data.
 */
export const opsMarks = pgTable('ops_marks', {
  key: text('key').primaryKey(),
  at: ts('at').notNull().defaultNow(),
  detail: jsonb('detail').notNull().default({}),
});

export const workerHeartbeats = pgTable('worker_heartbeats', {
  worker: text('worker').primaryKey(),
  seenAt: ts('seen_at').notNull(),
});
