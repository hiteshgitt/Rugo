import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

/** Talks to the same Rugo API as the phone line and the staff console, so everything stays in sync. */
export const API_URL = (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? 'https://rugo.ruyalab.com';
const TOKEN_KEY = 'rugo.session';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const tokenStore = {
  get: () => SecureStore.getItemAsync(TOKEN_KEY),
  set: (token: string) => SecureStore.setItemAsync(TOKEN_KEY, token),
  clear: () => SecureStore.deleteItemAsync(TOKEN_KEY),
};

/** Called when the server says the session is no longer valid. */
let onSignedOut: () => void = () => undefined;
export const setSignedOutHandler = (handler: () => void) => {
  onSignedOut = handler;
};

async function call<T>(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json', ...(init.headers as Record<string, string>) };
  if (init.body) headers['content-type'] = 'application/json';
  if (init.auth !== false) {
    const token = await tokenStore.get();
    if (token) headers.authorization = `Bearer ${token}`;
  }
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/v1/app${path}`, { ...init, headers });
  } catch {
    throw new ApiError('OFFLINE', 'No internet connection. Try again.', 0);
  }
  const payload = (await response.json().catch(() => ({}))) as { data?: T; error?: { code: string; message: string } };
  if (!response.ok) {
    if (response.status === 401 && init.auth !== false) {
      await tokenStore.clear();
      onSignedOut();
    }
    throw new ApiError(
      payload.error?.code ?? 'ERROR',
      payload.error?.message ?? 'Something went wrong',
      response.status,
    );
  }
  return payload.data as T;
}

export interface Profile {
  id: string;
  displayName: string | null;
  preferredLanguage: 'mr' | 'hi' | 'en';
  city: string | null;
  pinCode: string | null;
  phones: { number: string; verified: boolean }[];
  consents: Record<string, 'granted' | 'withdrawn'>;
}
export interface RequestSummary {
  id: string;
  reference: string;
  category: string;
  state: string;
  closeReason: string | null;
  updatedAt: string;
}
export interface RequestDetail extends RequestSummary {
  requirements: Record<string, string>;
  booking: { state: string; start: string | null; end: string | null; simulated: boolean } | null;
}
export interface QuoteOption {
  quoteId: string;
  quoteHash: string;
  totalPaise: number;
  taxIncluded: boolean;
  includes: string;
  availability: string;
  warranty: string;
  cancellationTerms: string;
  paymentTiming: string;
  businessName: string;
  locality: string | null;
  simulated: boolean;
}
export interface Options {
  reference: string;
  open: boolean;
  approved: boolean;
  options: QuoteOption[];
}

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
export interface FoundBusiness {
  placeId: string;
  name: string;
  address: string | null;
  rating: number | null;
  openNow: boolean | null;
  mapsUrl: string | null;
  distanceKm: number | null;
  /** Proves the name came from Rugo's search; sent back when asking. */
  ref: string;
}
export interface CallSummary {
  id: string;
  startedAt: string;
  /** A question typed in the app, not a call. */
  typed?: boolean;
  state: 'ACTIVE' | 'HANDOFF' | 'ENDED';
  handedOver: boolean;
  noted: Record<string, unknown>;
  requestId: string | null;
  /** What Rugo looked up on the call: prices, a shopping list, hotels, places. */
  found?: CallFound;
  /** Questions the caller asked Rugo to put to a business, and the answers. */
  questions?: {
    id: string;
    shop: string;
    question: string;
    status: 'open' | 'answered' | 'unreachable';
    answer: string | null;
    rating: 'helpful' | 'wrong' | null;
  }[];
}
export interface PrivacyRequestSummary {
  id: string;
  kind: 'access' | 'correction' | 'erasure';
  state: 'OPEN' | 'COMPLETED' | 'REJECTED';
  createdAt: string;
}

export interface Update {
  id: string;
  /** Null for answers from a business. */
  requestId: string | null;
  reference: string;
  kind: 'progress' | 'action' | 'good' | 'done' | 'closed';
  title: string;
  detail: string | null;
  at: string;
  /** For a business's answer: the customer's rating (null until rated). */
  answer?: { rating: 'helpful' | 'wrong' | null };
}

/** What Rugo read from a bill, for the customer to check before anything is saved. */
export interface ReadBill {
  shop: string | null;
  area: string | null;
  date: string | null;
  items: { item: string; priceInr: number }[];
}

/** A shopping list priced across stores (same shape as on a call). */
export interface ListComparison {
  items: {
    item: string;
    qty: number;
    cheapest: { seller: string; title: string; priceInr: number; url: string | null; match: 'same' | 'similar' } | null;
    offers: number;
  }[];
  stores: { seller: string; total: number; found: number }[];
  cheapestTotal: number;
  missing: string[];
  online_status: 'ok' | 'unavailable' | 'failed';
  checkedAt: string;
}
export type ListSource = { text: string } | { image: { mimeType: 'image/jpeg' | 'application/pdf'; base64: string } };

export const NOTICE_VERSION = 'draft-1';
/** Free ways to prove a number: a message to Rugo on WhatsApp, or sharing the number with Rugo's Telegram bot. */
export type Channel = 'whatsapp' | 'telegram';

export const api = {
  /**
   * A Rugo code challenge (test numbers), a WhatsApp or Telegram sign-in, a choice between them ('choose': ask
   * again with `method`), or { method: 'firebase' } when Firebase sends the code.
   */
  startSignIn: (phone: string, method?: Channel) =>
    call<
      | { challengeId: string; expiresInSeconds: number; devCode?: string }
      | { method: Channel; challengeId: string; code: string; link: string; expiresInSeconds: number }
      | { method: 'choose'; options: Channel[] }
      | { method: 'firebase'; phone: string }
    >('/auth/start', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ phone, ...(method ? { method } : {}) }),
    }),
  verifySignIn: (challengeId: string, code: string, acceptNotice: boolean) =>
    call<{ token: string; created: boolean }>('/auth/verify', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ challengeId, code, ...(acceptNotice ? { acceptNotice: NOTICE_VERSION } : {}) }),
    }),
  /** Whether WhatsApp or Telegram has proved the number yet; signs in once it has. */
  proofCheck: (challengeId: string, code: string, acceptNotice: boolean) =>
    call<{ status: 'waiting' } | { status: 'signed-in'; token: string; created: boolean }>('/auth/check', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ challengeId, code, ...(acceptNotice ? { acceptNotice: NOTICE_VERSION } : {}) }),
    }),
  /** Firebase's proof of the number, after Firebase checked the code on the phone. */
  firebaseSignIn: (idToken: string, acceptNotice: boolean) =>
    call<{ token: string; created: boolean }>('/auth/firebase', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ idToken, ...(acceptNotice ? { acceptNotice: NOTICE_VERSION } : {}) }),
    }),
  signOut: () => call<unknown>('/auth/sign-out', { method: 'POST', body: '{}' }),
  me: () => call<Profile>('/me'),
  updateMe: (change: Partial<Pick<Profile, 'displayName' | 'preferredLanguage' | 'city' | 'pinCode'>>) =>
    call<Profile>('/me', { method: 'PATCH', body: JSON.stringify(change) }),
  /** One-minute ticket for one Talk to Rugo call. */
  /** `language`: what the app shows now, so Rugo greets in it even if the profile says otherwise. */
  voiceTicket: (
    place: { area?: string; city?: string; pinCode?: string; lat?: number; lng?: number } | null,
    ask?: string,
    language?: Profile['preferredLanguage'],
  ) =>
    call<{ url: string; ticket: string }>('/voice-ticket', {
      method: 'POST',
      body: JSON.stringify({ ...(place ? { place } : {}), ...(ask ? { ask } : {}), ...(language ? { language } : {}) }),
    }),
  requests: () => call<RequestSummary[]>('/requests'),
  calls: () => call<CallSummary[]>('/calls'),
  updates: () => call<Update[]>('/updates'),
  findBusinesses: (query: string, near: { lat: number; lng: number } | null) =>
    call<FoundBusiness[]>('/businesses/search', { method: 'POST', body: JSON.stringify({ query, near }) }),
  askBusiness: (q: { placeId: string; shop: string; ref: string; question: string }) =>
    call<{ id: string }>('/questions', { method: 'POST', body: JSON.stringify(q) }),
  rateAnswer: (id: string, rating: 'helpful' | 'wrong') =>
    call<{ rating: string }>(`/answers/${id}/rating`, { method: 'PUT', body: JSON.stringify({ rating }) }),
  setPushToken: (token: string | null) =>
    call<{ enabled: boolean }>('/push-token', { method: 'PUT', body: JSON.stringify({ token }) }),
  setConsent: (purpose: 'provider_contact' | 'messaging', granted: boolean) =>
    call<Profile>('/consents', { method: 'PUT', body: JSON.stringify({ purpose, granted }) }),
  privacyRequests: () => call<PrivacyRequestSummary[]>('/privacy'),
  exportData: () => call<Record<string, unknown>>('/privacy/export', { method: 'POST', body: '{}' }),
  requestErasure: () =>
    call<{ id: string; alreadyRequested: boolean }>('/privacy/erasure', { method: 'POST', body: '{}' }),
  readBill: (image: { mimeType: 'image/jpeg'; base64: string }) =>
    call<ReadBill>('/bills/read', { method: 'POST', body: JSON.stringify({ image }) }),
  addBill: (bill: {
    shop: string;
    area?: string;
    pinCode: string;
    date?: string;
    items: { item: string; priceInr: number }[];
  }) => call<{ added: number }>('/bills', { method: 'POST', body: JSON.stringify(bill) }),
  readList: (source: ListSource) =>
    call<{ items: { item: string; qty: number }[] }>('/lists/read', { method: 'POST', body: JSON.stringify(source) }),
  compareList: (items: { item: string; qty: number }[], pinCode?: string) =>
    call<ListComparison>('/lists/compare', {
      method: 'POST',
      body: JSON.stringify({ items, ...(pinCode ? { pinCode } : {}) }),
    }),
  request: (id: string) => call<RequestDetail>(`/requests/${id}`),
  options: (id: string) => call<Options>(`/requests/${id}/options`),
  approve: (id: string, quote: QuoteOption, idempotencyKey: string) =>
    call<{ reference: string }>(`/requests/${id}/approve`, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify({ quoteId: quote.quoteId, quoteHash: quote.quoteHash }),
    }),
};
