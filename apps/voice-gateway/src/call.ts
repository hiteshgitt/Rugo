import {
  checkCaller,
  unsafeMatch,
  LIVE_HANDOFF_REASONS,
  SCRIPT,
  type HandoffReason,
  type LiveConversations,
  type RequestContext,
} from '@rugo/core';
import type { LiveHandlers, LiveSession, PlaceResult, ToolCall } from '@rugo/adapters';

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
  searchPlaces?(query: string): Promise<PlaceResult[]>;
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
        responses.push({ id: call.id, name: call.name, response: await this.searchPlaces(call.args.query) });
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
  private async searchPlaces(query: unknown): Promise<Record<string, unknown>> {
    if (!this.d.searchPlaces) return { result: "search is not available; Rugo's team will find options" };
    if (typeof query !== 'string' || !query.trim()) return { result: 'refused: give what and where' };
    if (this.searches >= MAX_SEARCHES) return { result: 'search limit reached for this call' };
    this.searches += 1;
    let results: PlaceResult[];
    try {
      results = await this.d.searchPlaces(query.trim().slice(0, 200));
    } catch {
      return { result: "search failed; try once more or say Rugo's team will find options" };
    }
    this.d.client.event({ type: 'places', query, results });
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
