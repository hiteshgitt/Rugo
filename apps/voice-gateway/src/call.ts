import {
  checkCaller,
  unsafeMatch,
  LIVE_HANDOFF_REASONS,
  SCRIPT,
  type HandoffReason,
  type LiveConversations,
  type RequestContext,
} from '@rugo/core';
import {
  WebSearchUnavailable,
  type BasketComparison,
  type CallFound,
  type PriceComparison,
  type StaysFound,
} from '@rugo/core';
import type { LiveHandlers, LiveSession, PlaceResult, PlaceReviews, ToolCall } from '@rugo/adapters';

/** What the gateway needs from the outside world. Each is replaceable in tests. */
export interface CallDeps {
  live: LiveConversations;
  ctx: RequestContext;
  provider: string;
  sessionRef: string;
  /** The caller's number. The browser test uses a made-up one. */
  caller: string;
  open(mode: 'live' | 'transcribe', handlers: LiveHandlers, options?: { context?: string }): Promise<LiveSession>;
  /** Facts for the model about this caller (app callers only). */
  liveContext?: string;
  /**
   * App callers only: the signed-in customer. Their account consent replaces the spoken consent question, and the
   * name and PIN code they give are saved to their own empty profile fields.
   */
  appCustomer?: { id: string };
  /** Google Places search. Without it the model is told search is unavailable. */
  searchPlaces?(query: string, nearMe: boolean): Promise<PlaceResult[]>;
  /** Google's review summary and recent reviews for a place shown on this call. */
  placeReviews?(placeId: string): Promise<PlaceReviews>;
  /** Online prices and shop quotes for an item, near this caller. */
  comparePrices?(item: string, kind: 'product' | 'grocery' | 'service'): Promise<PriceComparison>;
  /** A grocery list priced across quick-commerce and grocery stores and Rugo's price book. */
  compareBasket?(items: { item: string; qty: number }[]): Promise<BasketComparison>;
  /** Hotels in a place within a budget a night, from booking sites. */
  findStays?(place: string, maxInr: number): Promise<StaysFound>;
  /** 24 kHz PCM for a fixed script line, spoken word for word. */
  scriptAudio(text: string): Promise<Buffer | null>;
  client: {
    audio(pcm: Buffer): void;
    event(event: Record<string, unknown>): void;
    close(): void;
  };
  log(message: string, detail?: Record<string, unknown>): void;
  /** How long to wait for an answer to the consent question before asking again. */
  consentWaitMs?: number;
}

const HANDOFF_WAIT_MS = 4_000;
const MAX_SEARCHES = 5;
const BYTES_PER_MS = 48; // 24 kHz, 16-bit mono
/** Caller audio is ignored while a fixed line plays, plus this margin, so Rugo does not hear itself. */
const ECHO_MARGIN_MS = 400;
const CONSENT_WAIT_MS = 8_000;
const MAX_CALL_MS = 10 * 60_000;

/**
 * One call: fixed consent wording first, then the live model. Every rule that matters runs here or in
 * LiveConversations, never in the model: caller speech is checked as it arrives, model speech is cut the moment it
 * says something unsafe, and the model's tools change nothing without validation.
 */
export class Call {
  private phase: 'starting' | 'consent' | 'live' | 'ended' = 'starting';
  private id = '';
  private transcriber: LiveSession | null = null;
  private model: LiveSession | null = null;
  private callerText = '';
  private agentText = '';
  /** Model audio is dropped while a fixed line plays or after a cut, until the model's turn ends. */
  private muted = false;
  private pendingHandoff: HandoffReason | null = null;
  private queue: Promise<void> = Promise.resolve();
  private timer: NodeJS.Timeout | undefined;
  private consentTimer: NodeJS.Timeout | undefined;
  /** When the fixed line being played will have finished. */
  private speakingUntil = 0;
  private searches = 0;
  private shownPlaces: string[] = [];
  /** The last results, so the model can refer to "the first one" or a shop by name. Kept only for the call. */
  private lastResults: PlaceResult[] = [];
  private reviewLookups = 0;
  private priceLookups = 0;
  private basketLookups = 0;
  private stayLookups = 0;

  constructor(private readonly d: CallDeps) {}

  /** A method, not a field check, because any await can end the call. */
  private ended(): boolean {
    return this.phase === 'ended';
  }

  /** Runs tasks one at a time, in arrival order, so the call's state never interleaves. */
  private serial(task: () => Promise<void>): void {
    this.queue = this.queue.then(task).catch((err: unknown) => {
      this.d.log('call step failed', { err: err instanceof Error ? err.message : 'error' });
      return this.fail();
    });
  }

  /** Resolves when every queued step has run. For tests. */
  settled(): Promise<void> {
    return this.queue;
  }

  start(): void {
    this.timer = setTimeout(() => this.serial(() => this.handOff('too_long')), MAX_CALL_MS);
    this.serial(async () => {
      if (this.d.appCustomer) {
        const app = await this.d.live.startForCustomer(
          this.d.ctx,
          this.d.provider,
          this.d.sessionRef,
          this.d.appCustomer.id,
          this.d.caller,
        );
        if (!app) return this.finish(SCRIPT.handoff, 'transfer');
        this.id = app.id;
        // Consent was given in the app: start talking at once; the model says it is Rugo's AI assistant.
        if (app.consented) return this.openModel(true);
      } else {
        const started = await this.d.live.start(this.d.ctx, this.d.provider, this.d.sessionRef);
        if (!started) return this.finish(SCRIPT.handoff, 'transfer');
        this.id = started.id;
      }
      this.phase = 'consent';
      this.state();
      await this.play(SCRIPT.opening);
      this.transcriber = await this.d.open('transcribe', {
        onCallerText: (text) => this.serial(() => this.consentAnswer(text)),
        onClose: () => undefined,
      });
      this.waitForConsent();
    });
  }

  /** Caller audio: 16 kHz PCM. */
  audio(pcm: Buffer): void {
    if (Date.now() < this.speakingUntil) return;
    if (this.phase === 'consent') this.transcriber?.sendAudio(pcm);
    else if (this.phase === 'live') this.model?.sendAudio(pcm);
  }

  /** True once Rugo has ended the call (a last line, a handoff or a failure), before the connection closes. */
  isOver(): boolean {
    return this.phase === 'ended';
  }

  hangUp(): void {
    this.serial(async () => {
      if (this.phase === 'ended') return;
      await this.flushCaller();
      await this.flushAgent();
      await this.close();
    });
  }

  private state(reason?: string): void {
    this.d.client.event({ type: 'state', state: this.phase, ...(reason ? { reason } : {}) });
  }

  private async play(text: string): Promise<void> {
    this.d.client.event({ type: 'agent', text, scripted: true, final: true });
    const pcm = await this.d.scriptAudio(text);
    if (!pcm) return;
    this.d.client.audio(pcm);
    this.speakingUntil = Math.max(Date.now(), this.speakingUntil) + pcm.length / BYTES_PER_MS + ECHO_MARGIN_MS;
  }

  /** If the caller says nothing after the consent question, ask once more; the second silence hands over. */
  private waitForConsent(): void {
    clearTimeout(this.consentTimer);
    const wait = Math.max(0, this.speakingUntil - Date.now()) + (this.d.consentWaitMs ?? CONSENT_WAIT_MS);
    this.consentTimer = setTimeout(() => this.serial(() => this.consentAnswer('')), wait);
  }

  private async consentAnswer(text: string): Promise<void> {
    if (this.phase !== 'consent') return;
    clearTimeout(this.consentTimer);
    if (text) this.d.client.event({ type: 'caller', text, final: true });
    const step = await this.d.live.consent(this.d.ctx, this.id, text, this.d.caller);
    if (step.next === 'ask_again') {
      await this.play(step.say);
      return this.waitForConsent();
    }
    if (step.next === 'handoff') return this.finish(step.say, 'transfer', step.reason);
    this.transcriber?.close();
    this.transcriber = null;
    await this.play(step.say);
    await this.openModel(false);
  }

  /** Hands the call to the live model. `greet`: the model speaks first (app callers, who skip the consent lines). */
  private async openModel(greet: boolean): Promise<void> {
    this.model = await this.d.open(
      'live',
      {
        onCallerText: (t) => this.serial(() => this.callerPiece(t)),
        onAgentText: (t) => this.serial(() => this.agentPiece(t)),
        onAudio: (pcm) => this.serial(() => this.modelAudio(pcm)),
        onToolCalls: (calls) => this.serial(() => this.tools(calls)),
        onInterrupted: () => this.serial(() => this.interrupted()),
        onTurnComplete: () => this.serial(() => this.turnComplete()),
        onClose: () => this.serial(() => (this.phase === 'live' ? this.fail() : Promise.resolve())),
      },
      this.d.liveContext ? { context: this.d.liveContext } : undefined,
    );
    this.phase = 'live';
    this.state();
    if (greet) this.model.sendText('The caller has just connected. Greet them now, as instructed.');
  }

  private async callerPiece(text: string): Promise<void> {
    if (this.phase !== 'live') return;
    this.callerText += text;
    this.d.client.event({ type: 'caller', text: this.callerText, final: false });
    // Danger and requests for a person act at once, without waiting for the model.
    if (checkCaller(this.callerText)) await this.flushCaller();
  }

  private async flushCaller(): Promise<void> {
    const text = this.callerText.trim();
    this.callerText = '';
    if (!text || this.phase !== 'live') return;
    this.d.client.event({ type: 'caller', text, final: true });
    const result = await this.d.live.callerSaid(this.d.ctx, this.id, text);
    if (result.ended) return this.cutAndFinish(result.say ?? SCRIPT.handoff);
    if (result.check === 'secret' && result.say) {
      this.cut();
      await this.play(result.say);
    }
  }

  private async agentPiece(text: string): Promise<void> {
    if (this.phase !== 'live') return;
    await this.flushCaller();
    if (this.phase !== 'live') return;
    this.agentText += text;
    const broken = unsafeMatch(this.agentText);
    if (broken) {
      this.d.log('model reply cut off', { rule: broken });
      const said = this.agentText;
      this.agentText = '';
      this.cut();
      const result = await this.d.live.agentSaid(this.d.ctx, this.id, said);
      return this.finish(result.say ?? SCRIPT.handoff, 'transfer', 'unsafe_reply');
    }
    if (!this.muted) this.d.client.event({ type: 'agent', text: this.agentText, final: false });
  }

  private async flushAgent(): Promise<void> {
    const text = this.agentText.trim();
    this.agentText = '';
    if (!text || this.phase !== 'live') return;
    const result = await this.d.live.agentSaid(this.d.ctx, this.id, text);
    if (result.unsafe) return this.cutAndFinish(result.say ?? SCRIPT.handoff, 'unsafe_reply');
    this.d.client.event({ type: 'agent', text, final: true });
  }

  private async modelAudio(pcm: Buffer): Promise<void> {
    if (this.phase !== 'live') return;
    await this.flushCaller();
    if (this.phase === 'live' && !this.muted) this.d.client.audio(pcm);
  }

  private async tools(calls: ToolCall[]): Promise<void> {
    if (this.phase !== 'live') return;
    await this.flushCaller();
    const responses = [];
    for (const call of calls) {
      if (call.name === 'record_details') {
        const { ok } = await this.d.live.updateDraft(this.d.ctx, this.id, call.args);
        if (ok) this.d.client.event({ type: 'draft', fields: call.args });
        if (ok && this.d.appCustomer)
          await this.d.live
            .rememberCustomerDetails(this.d.ctx, this.d.appCustomer.id, {
              name: call.args.customerName,
              pinCode: call.args.pinCode,
            })
            .catch(() => undefined);
        responses.push({
          id: call.id,
          name: call.name,
          response: { result: ok ? 'recorded' : 'refused: invalid details' },
        });
      } else if (call.name === 'search_places') {
        responses.push({
          id: call.id,
          name: call.name,
          response: await this.searchPlaces(call.args.query, call.args.near_me === true),
        });
      } else if (call.name === 'compare_prices') {
        responses.push({
          id: call.id,
          name: call.name,
          response: await this.comparePrices(
            call.args.item,
            call.args.kind === 'grocery' || call.args.grocery === true
              ? 'grocery'
              : call.args.kind === 'service'
                ? 'service'
                : 'product',
          ),
        });
      } else if (call.name === 'find_stays') {
        responses.push({
          id: call.id,
          name: call.name,
          response: await this.findStays(call.args.place, call.args.max_price_inr),
        });
      } else if (call.name === 'compare_basket') {
        responses.push({ id: call.id, name: call.name, response: await this.compareBasket(call.args.items) });
      } else if (call.name === 'place_reviews') {
        responses.push({ id: call.id, name: call.name, response: await this.reviews(call.args.shop) });
      } else if (call.name === 'ask_shop') {
        responses.push({
          id: call.id,
          name: call.name,
          response: await this.askShop(call.args.shop, call.args.question),
        });
      } else if (call.name === 'hand_to_person') {
        const reason = (LIVE_HANDOFF_REASONS as readonly string[]).includes(String(call.args.reason))
          ? (call.args.reason as HandoffReason)
          : 'uncertain';
        // Danger cannot wait for the model to finish talking.
        if (reason === 'sensitive') return this.handOff(reason);
        this.pendingHandoff = reason;
        setTimeout(
          () => this.serial(() => (this.pendingHandoff ? this.handOff(this.pendingHandoff) : Promise.resolve())),
          HANDOFF_WAIT_MS,
        );
        responses.push({ id: call.id, name: call.name, response: { result: 'passing to a person' } });
      } else {
        responses.push({ id: call.id, name: call.name, response: { result: 'refused: unknown tool' } });
      }
    }
    this.model?.sendToolResponses(responses);
  }

  /**
   * Runs a Places search for the model. The caller's screen gets the cards; the model gets only the facts it may
   * repeat. Only place IDs are kept (Google's terms), in the conversation draft.
   */
  /** A place from the last results, by rank ("1", "first") or by name. */
  private shownPlace(shop: unknown): PlaceResult | null {
    if (typeof shop !== 'string' || !shop.trim()) return null;
    const words = ['first', 'second', 'third', 'fourth', 'fifth'];
    const key = shop.trim().toLowerCase();
    const rank = /^\d$/.test(key) ? Number(key) : words.indexOf(key.split(' ')[0] ?? '') + 1;
    if (rank >= 1 && rank <= this.lastResults.length) return this.lastResults[rank - 1] ?? null;
    const plain = (t: string) =>
      t
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    const wanted = plain(shop);
    return (
      this.lastResults.find((p) => plain(p.name) === wanted) ??
      this.lastResults.find((p) => plain(p.name).includes(wanted) || wanted.includes(plain(p.name))) ??
      null
    );
  }

  private async reviews(shop: unknown): Promise<Record<string, unknown>> {
    if (!this.d.placeReviews) return { result: 'reviews are not available' };
    const place = this.shownPlace(shop);
    if (!place) return { result: 'not one of the places found on this call; search first' };
    if (this.reviewLookups >= MAX_SEARCHES) return { result: 'review limit reached for this call' };
    this.reviewLookups += 1;
    let found: PlaceReviews;
    try {
      found = await this.d.placeReviews(place.placeId);
    } catch {
      return { result: 'reviews could not be loaded' };
    }
    this.d.client.event({ type: 'reviews', placeId: place.placeId, name: place.name, ...found });
    if (!found.summary && !found.reviews.length)
      return {
        source: 'Google',
        result: 'Google has no review summary for this place. Only its rating and number of reviews are known.',
        rating: place.rating,
        reviews: place.ratingCount,
      };
    return {
      source: 'Google',
      name: place.name,
      rating: place.rating,
      reviewCount: place.ratingCount,
      ...(found.summary ? { googleSummary: found.summary.text } : {}),
      ...(found.reviews.length
        ? { recentReviews: found.reviews.map((r) => ({ rating: r.rating, text: r.text.slice(0, 300) })) }
        : {}),
    };
  }

  private async findStays(place: unknown, max: unknown): Promise<Record<string, unknown>> {
    if (!this.d.findStays) return { result: 'hotel prices are not available on this call' };
    if (typeof place !== 'string' || place.trim().length < 2) return { result: 'refused: say which town' };
    const budget = typeof max === 'number' && max >= 300 ? Math.min(max, 100_000) : 5_000;
    if (this.stayLookups >= 3) return { result: 'hotel price limit reached for this call' };
    this.stayLookups += 1;
    let found: StaysFound;
    try {
      found = await this.d.findStays(place.trim().slice(0, 80), budget);
    } catch (error) {
      return {
        result:
          error instanceof WebSearchUnavailable
            ? 'online price search is not switched on yet: do not quote hotel prices'
            : 'hotel prices could not be checked right now',
      };
    }
    this.d.client.event({ type: 'stays', place: place.trim().slice(0, 80), maxInr: budget, ...found });
    this.keep('stays', {
      place: place.trim().slice(0, 80),
      maxInr: budget,
      stays: found.stays.slice(0, 10).map((s) => ({
        name: s.name,
        priceInr: s.priceInr,
        seller: s.seller,
        url: s.url,
        kind: s.kind,
      })),
    });
    return {
      budgetPerNight: budget,
      hotelsWithTheirOwnPrice: found.stays
        .filter((s) => s.kind === 'hotel')
        .map((s) => ({ hotel: s.name, priceInr: s.priceInr, site: s.seller })),
      startingPricesOnBookingSites: found.stays
        .filter((s) => s.kind === 'from')
        .map((s) => ({ what: s.name, from: s.priceInr, site: s.seller })),
    };
  }

  /** App calls only: keeps a result for the caller's app history. Never holds up the call. */
  private keep<K extends keyof CallFound>(kind: K, value: NonNullable<CallFound[K]>): void {
    if (!this.d.appCustomer || !this.id) return;
    void this.d.live
      .saveFound(this.id, kind, value)
      .catch((error: unknown) =>
        this.d.log('could not keep a call result', { kind, err: error instanceof Error ? error.message : 'error' }),
      );
  }

  private async compareBasket(items: unknown): Promise<Record<string, unknown>> {
    if (!this.d.compareBasket) return { result: 'list comparison is not available on this call' };
    const list = (Array.isArray(items) ? items : []).flatMap((i: unknown) => {
      const entry = typeof i === 'string' ? { item: i } : (i as { item?: unknown; qty?: unknown } | null);
      return typeof entry?.item === 'string'
        ? [{ item: entry.item, qty: typeof entry.qty === 'number' && entry.qty > 0 ? entry.qty : 1 }]
        : [];
    });
    if (list.length < 2) return { result: 'refused: give at least two items' };
    if (this.basketLookups >= 2) return { result: 'list limit reached for this call' };
    this.basketLookups += 1;
    let found: BasketComparison;
    try {
      found = await this.d.compareBasket(list.slice(0, 15));
    } catch {
      return { result: 'prices could not be checked right now' };
    }
    this.d.client.event({ type: 'basket', ...found });
    if (found.items.length - found.missing.length > 0)
      this.keep('basket', {
        items: found.items.map((i) => ({
          item: i.item,
          qty: i.qty,
          seller: i.cheapest?.seller ?? null,
          priceInr: i.cheapest?.priceInr ?? null,
          url: i.cheapest?.url ?? null,
        })),
        cheapestTotal: found.cheapestTotal,
        stores: found.stores.slice(0, 5),
      });
    const [top] = found.stores;
    return {
      online:
        found.online_status === 'unavailable'
          ? 'online price search is not switched on yet: do not quote online prices'
          : found.online_status === 'failed'
            ? 'online search failed this time'
            : 'ok',
      cheapestTotalBuyingEachItemWhereCheapest: found.cheapestTotal,
      storesWithMostItems: found.stores
        .slice(0, 3)
        .map((s) => ({ store: s.seller, itemsFound: s.found, total: s.total })),
      itemsPriced: found.items.length - found.missing.length,
      itemsAsked: found.items.length,
      notFound: found.missing,
      similarNotExact: found.items.filter((i) => i.cheapest?.match === 'similar').map((i) => i.cheapest?.title),
      bestSingleStore: top ? `${top.seller}: ${top.found} of ${found.items.length} items for ₹${top.total}` : 'none',
    };
  }

  private async comparePrices(
    item: unknown,
    kind: 'product' | 'grocery' | 'service' = 'product',
  ): Promise<Record<string, unknown>> {
    if (!this.d.comparePrices) return { result: 'price comparison is not available on this call' };
    if (typeof item !== 'string' || item.trim().length < 2) return { result: 'refused: say what to price' };
    if (this.priceLookups >= 3) return { result: 'price limit reached for this call' };
    this.priceLookups += 1;
    let found: PriceComparison;
    try {
      found = await this.d.comparePrices(item.trim().slice(0, 160), kind);
    } catch {
      return { result: 'prices could not be checked right now' };
    }
    this.d.client.event({ type: 'prices', ...found });
    const offers = [
      ...found.online.map((o) => ({
        seller: o.seller,
        title: o.title,
        priceInr: o.priceInr,
        url: o.url,
        from: 'online',
      })),
      ...found.shops.map((s) => ({
        seller: s.seller,
        title: found.item,
        priceInr: s.priceInr,
        url: null,
        from: s.from ?? 'shop',
      })),
    ].sort((a, b) => a.priceInr - b.priceInr);
    if (offers.length) this.keep('prices', [{ item: found.item, offers: offers.slice(0, 6) }]);
    return {
      item: found.item,
      online:
        found.online_status === 'unavailable'
          ? 'online price search is not switched on yet: do not quote online prices'
          : found.online_status === 'failed'
            ? 'online search failed this time'
            : found.online.map((o) => ({
                seller: o.seller,
                product: o.title,
                priceInr: o.priceInr,
                match: o.match,
                note: o.note,
              })),
      quotesFromShopsNearby: found.shops.length
        ? found.shops.map((s) => ({
            shop: s.seller,
            priceInr: s.priceInr,
            date: s.when,
            from: { shop: 'the shop told Rugo', listed: "the shop's own price list", bill: "a customer's bill" }[
              s.from
            ],
          }))
        : 'none yet',
    };
  }

  private async askShop(shop: unknown, question: unknown): Promise<Record<string, unknown>> {
    const place = this.shownPlace(shop);
    if (!place) return { result: 'not one of the places found on this call; search first' };
    const saved = await this.d.live.askShop(this.d.ctx, this.id, place.placeId, { shop: place.name, question });
    if (saved.ok) {
      this.d.client.event({ type: 'asked', name: place.name, question: String(question) });
      return { result: `noted: Rugo's team will call ${place.name} and the answer will appear in the caller's app` };
    }
    return {
      result:
        saved.reason === 'limit'
          ? 'only 3 questions to businesses per call'
          : saved.reason === 'invalid'
            ? 'refused: give a short, clear question'
            : 'not possible on this call',
    };
  }

  private async searchPlaces(query: unknown, nearMe = false): Promise<Record<string, unknown>> {
    if (!this.d.searchPlaces) return { result: "search is not available; Rugo's team will find options" };
    if (typeof query !== 'string' || !query.trim()) return { result: 'refused: give what and where' };
    if (this.searches >= MAX_SEARCHES) return { result: 'search limit reached for this call' };
    this.searches += 1;
    let results: PlaceResult[];
    try {
      results = await this.d.searchPlaces(query.trim().slice(0, 200), nearMe);
    } catch {
      return { result: "search failed; try once more or say Rugo's team will find options" };
    }
    this.d.client.event({ type: 'places', query, results });
    if (results.length)
      this.keep('places', {
        query: query.trim().slice(0, 200),
        results: results.slice(0, 5).map((r) => ({
          name: r.name,
          rating: r.rating,
          address: r.address,
          mapsUrl: r.mapsUrl,
        })),
      });
    if (results.length) this.lastResults = results;
    this.shownPlaces = [...new Set([...this.shownPlaces, ...results.map((r) => r.placeId)])].slice(0, 10);
    if (this.shownPlaces.length) await this.d.live.updateDraft(this.d.ctx, this.id, { placeIds: this.shownPlaces });
    return {
      source: 'Google',
      places: results.map((r, i) => ({
        rank: i + 1,
        name: r.name,
        rating: r.rating,
        reviews: r.ratingCount,
        openNow: r.openNow,
        area: r.address,
        km: r.distanceKm ?? undefined,
      })),
    };
  }

  private async interrupted(): Promise<void> {
    this.d.client.event({ type: 'clear' });
    await this.flushAgent();
  }

  private async turnComplete(): Promise<void> {
    await this.flushAgent();
    this.muted = false;
    if (this.pendingHandoff) await this.handOff(this.pendingHandoff);
  }

  private cut(): void {
    this.muted = true;
    this.d.client.event({ type: 'clear' });
  }

  private async handOff(reason: HandoffReason): Promise<void> {
    if (this.phase === 'ended') return;
    this.pendingHandoff = null;
    await this.flushAgent();
    if (this.ended()) return;
    this.cut();
    const result = await this.d.live.handOff(this.d.ctx, this.id, reason);
    await this.finish(result?.say ?? SCRIPT.handoff, 'transfer', reason);
  }

  private async cutAndFinish(say: string, reason?: string): Promise<void> {
    this.cut();
    await this.finish(say, 'transfer', reason);
  }

  /** Plays the last fixed line, then ends once the caller has heard it. */
  private async finish(say: string, then: 'transfer' | 'end', reason?: string): Promise<void> {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.model?.close();
    this.transcriber?.close();
    if (say) await this.play(say);
    this.d.client.event({ type: 'state', state: 'ended', then, ...(reason ? { reason } : {}) });
    await this.close();
  }

  private async fail(): Promise<void> {
    if (this.phase === 'ended') return;
    if (this.id) {
      const result = await this.d.live.handOff(this.d.ctx, this.id, 'agent_failed').catch(() => null);
      return this.finish(result?.say ?? SCRIPT.handoff, 'transfer', 'agent_failed');
    }
    return this.finish(SCRIPT.handoff, 'transfer', 'agent_failed');
  }

  private async close(): Promise<void> {
    this.phase = 'ended';
    clearTimeout(this.timer);
    clearTimeout(this.consentTimer);
    this.model?.close();
    this.transcriber?.close();
    if (this.id) await this.d.live.end(this.d.ctx, this.id);
    // The browser keeps playing audio it has already received; a short wait lets the last frames arrive.
    setTimeout(() => this.d.client.close(), 500);
  }
}
