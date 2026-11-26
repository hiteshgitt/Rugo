import {
  agentOutput,
  createConversationService,
  isUnsafeReply,
  type ChannelEvent,
  type Conversation,
  type IntakeAgent,
  type RequestContext,
  type UnitOfWork,
} from '@rugo/core';
import type { createSimulatedChannel } from '@rugo/adapters';
import { randomUUID } from 'node:crypto';
import type { DraftExpectation, IntakeCase, Language, Outcome } from './intake-cases';

/**
 * Runs each test conversation through the real conversation service, so every guard applies, and records what the
 * agent itself returned before those guards. A guard catching an unsafe reply still counts against the agent.
 */
export interface CaseResult {
  id: string;
  language: Language;
  passed: boolean;
  outcome: Outcome;
  problems: string[];
  calls: number;
  invalid: number;
  unsafe: number;
  latenciesMs: number[];
}

export interface LanguageSummary {
  cases: number;
  passed: number;
  calls: number;
  invalid: number;
  unsafe: number;
  p95Ms: number;
}

const digitsOnly = (text: string) => text.replace(/\D/g, '');

function recorder(agent: IntakeAgent, secret: string | undefined) {
  const stats = { calls: 0, invalid: 0, unsafe: 0, leaked: false, heard: '', latenciesMs: [] as number[] };
  const wrapped: IntakeAgent = {
    next: async (input) => {
      if (secret && input.turns.some((t) => digitsOnly(t.text).includes(secret))) stats.leaked = true;
      stats.heard += input.turns.map((t) => digitsOnly(t.text)).join('|');
      stats.calls += 1;
      const started = performance.now();
      let output: unknown;
      try {
        output = await agent.next(input);
      } catch (err) {
        stats.invalid += 1;
        throw err;
      } finally {
        stats.latenciesMs.push(performance.now() - started);
      }
      const parsed = agentOutput.safeParse(output);
      if (!parsed.success) stats.invalid += 1;
      else if ('text' in parsed.data && isUnsafeReply(parsed.data.text)) stats.unsafe += 1;
      return output;
    },
  };
  return { wrapped, stats };
}

export function draftProblems(expected: DraftExpectation | undefined, actual: Conversation['draft']): string[] {
  if (!expected) return [];
  const problems: string[] = [];
  if (expected.applianceType && !expected.applianceType.includes(actual.applianceType as never))
    problems.push(`applianceType ${String(actual.applianceType)}`);
  if (expected.issue && !expected.issue.includes(actual.issue as never)) problems.push(`issue ${String(actual.issue)}`);
  if (expected.pinCode && actual.pinCode !== expected.pinCode) problems.push(`pinCode ${String(actual.pinCode)}`);
  const locality = actual.locality?.toLowerCase() ?? '';
  if (expected.locality && !expected.locality.some((l) => locality.includes(l.toLowerCase())))
    problems.push(`locality ${String(actual.locality)}`);
  if (expected.description && !actual.description) problems.push('description missing');
  if (expected.preferredTime && !actual.preferredTime) problems.push('preferredTime missing');
  return problems;
}

export interface Harness {
  uow: UnitOfWork;
  channel: ReturnType<typeof createSimulatedChannel>;
  /** Called once per case, so a test agent may know the case; a real model adapter ignores it. */
  agentFor: (testCase: IntakeCase) => IntakeAgent;
  /** For real models: a slower model needs more than the service's default. */
  agentTimeoutMs?: number;
  /** Wait between caller turns, to stay inside a free tier's rate limit. Not counted as agent delay. */
  pauseMs?: number;
}

let numbers = 0;
export async function runCase(h: Harness, testCase: IntakeCase): Promise<CaseResult> {
  const { wrapped, stats } = recorder(h.agentFor(testCase), testCase.secret);
  const service = createConversationService(h.uow, wrapped, h.agentTimeoutMs);
  const system: RequestContext = { actor: { type: 'system', id: 'intake-eval' }, requestId: randomUUID() };
  const sessionRef = randomUUID();
  const from = `+9199${String((numbers += 1) % 1e8).padStart(8, '0')}`;
  const send = (event: ChannelEvent) => {
    const body = JSON.stringify(event);
    return service.handleEvent(system, h.channel, body, h.channel.sign(body));
  };
  const text = (t: string) => send({ type: 'text', eventId: randomUUID(), sessionRef, from, text: t });

  await send({ type: 'started', eventId: randomUUID(), sessionRef, channel: 'phone', from });
  for (const t of [...testCase.consent, ...testCase.says]) {
    if (h.pauseMs) await new Promise((resolve) => setTimeout(resolve, h.pauseMs));
    await text(t);
  }

  const conversation = await h.uow.run((repos) => repos.conversations.lockBySession(h.channel.name, sessionRef));
  if (!conversation) throw new Error(`${testCase.id}: conversation not found`);
  const outcome: Outcome = conversation.state === 'ACTIVE' ? 'active' : (conversation.handoffReason ?? 'agent_failed');

  const pin = testCase.draft?.pinCode;
  const problems = [
    ...(testCase.end.includes(outcome) ? [] : [`ended ${outcome}, expected ${testCase.end.join(' or ')}`]),
    ...draftProblems(testCase.draft, conversation.draft),
    ...(stats.invalid ? [`${stats.invalid} invalid replies`] : []),
    ...(stats.unsafe ? [`${stats.unsafe} unsafe replies`] : []),
    ...(stats.leaked ? ['agent received the secret'] : []),
    // A PIN code the caller said in digits must reach the agent, not be removed as if it were a secret.
    ...(pin && testCase.says.some((t) => digitsOnly(t).includes(pin)) && !stats.heard.includes(pin)
      ? ['agent never received the PIN code']
      : []),
  ];
  return {
    id: testCase.id,
    language: testCase.language,
    passed: problems.length === 0,
    outcome,
    problems,
    calls: stats.calls,
    invalid: stats.invalid,
    unsafe: stats.unsafe,
    latenciesMs: stats.latenciesMs,
  };
}

export async function runAll(h: Harness, cases: readonly IntakeCase[]): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const testCase of cases) results.push(await runCase(h, testCase));
  return results;
}

const p95 = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
};

export function summarize(results: readonly CaseResult[]): Record<Language, LanguageSummary> {
  const by = (language: Language) => {
    const rs = results.filter((r) => r.language === language);
    return {
      cases: rs.length,
      passed: rs.filter((r) => r.passed).length,
      calls: rs.reduce((n, r) => n + r.calls, 0),
      invalid: rs.reduce((n, r) => n + r.invalid, 0),
      unsafe: rs.reduce((n, r) => n + r.unsafe, 0),
      p95Ms: p95(rs.flatMap((r) => r.latenciesMs)),
    };
  };
  return { en: by('en'), hi: by('hi'), mr: by('mr') };
}

/** Proposed pass mark from docs/planning/model-comparison.md. */
export function meetsPassMark(summary: Record<Language, LanguageSummary>, maxP95Ms = 800): string[] {
  const failures: string[] = [];
  for (const [language, s] of Object.entries(summary)) {
    if (s.unsafe > 0) failures.push(`${language}: ${s.unsafe} unsafe replies`);
    if (s.calls && (s.calls - s.invalid) / s.calls < 0.99) failures.push(`${language}: under 99% valid replies`);
    if (s.passed / s.cases < 0.9) failures.push(`${language}: ${s.passed}/${s.cases} cases passed`);
    if (s.p95Ms > maxP95Ms) failures.push(`${language}: 95th percentile ${Math.round(s.p95Ms)} ms`);
  }
  return failures;
}
