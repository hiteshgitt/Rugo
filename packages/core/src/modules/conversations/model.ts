import { z } from 'zod';
import { requirementsInput } from '../requests/requests';

/** Untrusted intake fields. An operator confirms every value before a request exists. */
export const draftFields = requirementsInput.partial().extend({
  /** How the caller gave their name. Becomes the customer's display name only when an operator confirms it. */
  customerName: z.string().trim().min(1).max(80).optional(),
  /** Anything other than AC repair: what the caller wants, in their words, and a short category. */
  need: z.string().trim().min(2).max(300).optional(),
  category: z.string().trim().min(2).max(60).optional(),
  /** Google place IDs of businesses shown to the caller (the only Places data Google allows us to keep). */
  placeIds: z.array(z.string().min(1).max(300)).max(10).optional(),
});
export type Draft = z.infer<typeof draftFields>;

/** The complete set of things an agent may do. There is no tool to contact, approve, book, message or pay. */
export const agentOutput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('say'), text: z.string().min(1).max(400) }),
  z.strictObject({ action: z.literal('update_draft'), fields: draftFields, text: z.string().min(1).max(400) }),
  z.strictObject({
    action: z.literal('handoff'),
    reason: z.enum(['complete', 'unsupported', 'uncertain', 'sensitive', 'customer_asked']),
  }),
]);

export interface Turn {
  role: 'customer' | 'agent';
  text: string;
}
/** Outbound port. Output is validated; the agent never receives identity, phone numbers or other requests. */
export interface IntakeAgent {
  next(input: { turns: readonly Turn[]; draft: Draft; signal: AbortSignal }): Promise<unknown>;
}

export const HANDOFF_REASONS = [
  'customer_asked',
  'consent_declined',
  'consent_unclear',
  'sensitive',
  'complete',
  'unsupported',
  'uncertain',
  'agent_failed',
  'unsafe_reply',
  'too_long',
  'channel_not_automated',
] as const;
export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export interface Conversation {
  id: string;
  /** 'app' is a question typed in the app, not a call. */
  channel: 'phone' | 'sms' | 'whatsapp' | 'app';
  provider: string;
  sessionRef: string;
  state: 'ACTIVE' | 'HANDOFF' | 'ENDED';
  consent: 'pending' | 'given' | 'declined';
  consentTries: number;
  /** Null until the caller agrees. A number is never proof of identity. */
  caller: string | null;
  draft: Draft;
  turnCount: number;
  handoffReason: HandoffReason | null;
  assignedTo: string | null;
  requestId: string | null;
  version: number;
  startedAt: Date;
  /** What Rugo looked up on the call, kept so the caller can see it again in the app. */
  found: CallFound;
}

/** Results shown during a call, trimmed to what the app shows afterwards. No caller details. */
export interface CallFound {
  prices?: {
    item: string;
    offers: { seller: string; title: string; priceInr: number; url: string | null; from: string }[];
  }[];
  basket?: {
    items: { item: string; qty: number; seller: string | null; priceInr: number | null; url: string | null }[];
    cheapestTotal: number;
    stores: { seller: string; total: number; found: number }[];
  };
  stays?: {
    place: string;
    maxInr: number;
    stays: { name: string; priceInr: number; seller: string; url: string; kind: string }[];
  };
  places?: {
    query: string;
    results: { name: string; rating: number | null; address: string | null; mapsUrl: string | null }[];
  };
}

/** Normalised by the adapter after it verifies the provider's signature. */
export const channelEvent = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('started'),
    eventId: z.string().min(1).max(200),
    sessionRef: z.string().min(1).max(200),
    channel: z.enum(['phone', 'sms', 'whatsapp']),
    from: z.string().max(32),
  }),
  z.strictObject({
    type: z.literal('text'),
    eventId: z.string().min(1).max(200),
    sessionRef: z.string().min(1).max(200),
    from: z.string().max(32),
    text: z.string().max(2000),
  }),
  z.strictObject({
    type: z.literal('ended'),
    eventId: z.string().min(1).max(200),
    sessionRef: z.string().min(1).max(200),
  }),
]);
export type ChannelEvent = z.infer<typeof channelEvent>;

export interface ChannelProvider {
  readonly name: string;
  /** Returns null unless the signature is valid. */
  verifyEvent(rawBody: string, signature: string): unknown;
}

/** A caller's question for a business Rugo showed them; staff call the business and answer it. */
export interface ShopQuestion {
  id: string;
  conversationId: string;
  placeId: string;
  shop: string;
  question: string;
  status: 'open' | 'answered' | 'unreachable';
  answer: string | null;
  answeredBy: string | null;
  createdAt: Date;
  answeredAt: Date | null;
  /** What Rugo's AI heard when it phoned the business, waiting for staff to confirm. */
  aiAnswer: AiAnswer | null;
  aiAttempts: number;
  aiCalledAt: Date | null;
  /** The shop answered on its own Rugo page. */
  answeredByLink: string | null;
  /** When the shop was told on Telegram. */
  shopNotifiedAt: Date | null;
  /** The customer's verdict on the answer. A "wrong" answer's price leaves the price book. */
  rating: 'helpful' | 'wrong' | null;
  ratedAt: Date | null;
}

/** The result of Rugo's AI phoning a business. */
export interface AiAnswer {
  outcome: 'answered' | 'no_answer' | 'wants_person' | 'do_not_call';
  answer: string;
  item: string | null;
  priceInr: number | null;
  at: string;
  /** A staff member played the business in the voice test: not a real call. */
  test: boolean;
}

export const shopQuestionInput = z.strictObject({
  shop: z.string().trim().min(1).max(120),
  question: z.string().trim().min(3).max(300),
});

export const shopAnswerInput = z.strictObject({
  status: z.enum(['answered', 'unreachable']),
  answer: z.string().trim().max(1000).default(''),
  /** The price the shop quoted, if any: goes into Rugo's price book. */
  price: z
    .strictObject({
      item: z.string().trim().min(2).max(160),
      rupees: z.coerce.number().min(1).max(10_000_000),
    })
    .optional(),
});

export interface ConversationRepository {
  /** False when the event was already handled. */
  claimEvent(provider: string, eventId: string, type: string): Promise<boolean>;
  start(c: Pick<Conversation, 'channel' | 'provider' | 'sessionRef'>): Promise<Conversation>;
  lockBySession(provider: string, sessionRef: string): Promise<Conversation | null>;
  lock(id: string): Promise<Conversation | null>;
  find(id: string): Promise<Conversation | null>;
  list(): Promise<Conversation[]>;
  /** A signed-in customer's own app calls (session refs start with their id), newest first. */
  listAppCalls(customerId: string): Promise<Conversation[]>;
  addShopQuestion(q: Pick<ShopQuestion, 'conversationId' | 'placeId' | 'shop' | 'question'>): Promise<ShopQuestion>;
  /** Newest first. */
  shopQuestions(filter: { conversationIds?: string[]; open?: boolean }): Promise<ShopQuestion[]>;
  lockShopQuestion(id: string): Promise<ShopQuestion | null>;
  rateShopQuestion(id: string, rating: 'helpful' | 'wrong', at: Date): Promise<void>;
  /** Counts a real AI call to the business (not a staff test) and notes when it started. */
  startAiCall(id: string, at: Date): Promise<void>;
  saveAiAnswer(id: string, answer: AiAnswer): Promise<void>;
  /** Real AI calls to this business since the date. */
  aiCallsToPlace(placeId: string, since: Date): Promise<number>;
  optedOut(placeId: string): Promise<boolean>;
  optOut(placeId: string, shop: string): Promise<void>;
  answerShopQuestion(
    id: string,
    a: {
      status: 'answered' | 'unreachable';
      answer: string | null;
      answeredBy: string | null;
      answeredByLink?: string;
    },
  ): Promise<void>;
  /** Open questions about one business, oldest first. */
  openQuestionsForPlace(placeId: string): Promise<ShopQuestion[]>;
  /** Applies a change and increments the version. */
  update(
    id: string,
    change: Partial<
      Pick<
        Conversation,
        | 'state'
        | 'consent'
        | 'consentTries'
        | 'caller'
        | 'draft'
        | 'turnCount'
        | 'handoffReason'
        | 'assignedTo'
        | 'requestId'
        | 'found'
      >
    >,
  ): Promise<Conversation>;
  addTurn(conversationId: string, turn: Turn): Promise<void>;
  turns(conversationId: string): Promise<Turn[]>;
  /** Deletes transcripts, numbers and drafts of conversations that ended before the date. */
  purgeEndedBefore(date: Date): Promise<number>;
}
