import type { LiveHandlers, LiveSession, ToolCall } from '@rugo/adapters';
import { businessCallContext, type BusinessCalls, type RequestContext } from '@rugo/core';

const MAX_CALL_MS = 3 * 60_000;

export interface BusinessCallDeps {
  calls: BusinessCalls;
  ctx: RequestContext;
  questionId: string;
  /** A staff member plays the business in the browser; nothing is dialled. */
  test: boolean;
  open(mode: 'business', handlers: LiveHandlers, options: { context: string }): Promise<LiveSession>;
  client: {
    /** 24 kHz PCM from the model. */
    audio(pcm: Buffer): void;
    event(e: Record<string, unknown>): void;
    close(): void;
  };
  log(message: string, detail?: Record<string, unknown>): void;
}

/**
 * Rugo's AI phoning a business with one customer question. The model only talks and calls its two tools; whether the
 * call may happen at all, and what is kept, is decided by BusinessCalls. No transcript is stored: only the answer.
 */
export class BusinessCall {
  private model: LiveSession | null = null;
  private ended = false;
  private recorded = false;
  private agentText = '';
  private callerText = '';
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly d: BusinessCallDeps) {}

  async start(): Promise<void> {
    let context: string;
    try {
      context = businessCallContext(await this.d.calls.start(this.d.ctx, this.d.questionId, this.d.test));
    } catch (error) {
      this.note(error instanceof Error ? error.message : 'This call is not allowed');
      return this.finish();
    }
    this.timer = setTimeout(() => void this.finish(), MAX_CALL_MS);
    try {
      this.model = await this.d.open(
        'business',
        {
          onAudio: (pcm) => !this.ended && this.d.client.audio(pcm),
          onAgentText: (t) => this.line('agent', (this.agentText += t), false),
          onCallerText: (t) => this.line('caller', (this.callerText += t), false),
          onInterrupted: () => this.d.client.event({ type: 'clear' }),
          onTurnComplete: () => {
            if (this.callerText) this.line('caller', this.callerText, true);
            if (this.agentText) this.line('agent', this.agentText, true);
            this.callerText = '';
            this.agentText = '';
          },
          onToolCalls: (calls) => void this.tools(calls),
          onClose: () => void this.finish(),
        },
        { context },
      );
    } catch (error) {
      this.d.log('business call could not start', { err: error instanceof Error ? error.message : 'error' });
      this.note('Rugo could not start the call. Try again in a minute.');
      return this.finish();
    }
    this.d.client.event({ type: 'state', state: 'live' });
    // On a real line the business has just picked up; in the test the staff member is listening.
    this.model.sendText('The business has picked up the phone. Start now, as instructed.');
  }

  /** The business speaking (16 kHz PCM). */
  audio(pcm: Buffer): void {
    if (!this.ended) this.model?.sendAudio(pcm);
  }

  hangUp(): void {
    void this.finish();
  }

  private line(type: 'agent' | 'caller', text: string, final: boolean): void {
    this.d.client.event({ type, text, final });
  }

  private note(text: string): void {
    this.d.client.event({ type: 'agent', text, final: true, scripted: true });
  }

  private async tools(calls: ToolCall[]): Promise<void> {
    const responses: { id: string; name: string; response: Record<string, unknown> }[] = [];
    for (const call of calls) {
      if (call.name === 'record_answer') {
        const { ok } = await this.d.calls.record(this.d.ctx, this.d.questionId, call.args, this.d.test);
        if (ok) {
          this.recorded = true;
          this.d.client.event({ type: 'draft', fields: { result: String(call.args.outcome ?? '') } });
        }
        responses.push({
          id: call.id,
          name: call.name,
          response: {
            result: ok ? 'recorded: thank them and end the call' : 'not recorded: give the outcome and what they said',
          },
        });
      } else if (call.name === 'end_call') {
        responses.push({ id: call.id, name: call.name, response: { result: 'ending' } });
        // Let the goodbye play first.
        setTimeout(() => void this.finish(), 2_500);
      } else responses.push({ id: call.id, name: call.name, response: { result: 'unknown tool' } });
    }
    this.model?.sendToolResponses(responses);
  }

  private async finish(): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer);
    this.model?.close();
    // A call that ended before the AI recorded anything still tells staff it got no answer.
    if (!this.recorded && this.model)
      await this.d.calls
        .record(
          this.d.ctx,
          this.d.questionId,
          { outcome: 'no_answer', answer: 'The call ended before an answer.' },
          this.d.test,
        )
        .catch(() => undefined);
    this.d.client.event({ type: 'state', state: 'ended' });
    this.d.client.close();
  }
}
