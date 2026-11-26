import { createScriptedAgent, createSimulatedChannel } from '@rugo/adapters';
import { draftFields, type Draft, type IntakeAgent } from '@rugo/core';
import { createDatabase, createUnitOfWork } from '@rugo/db';
import { afterAll, describe, expect, it } from 'vitest';
import { INTAKE_CASES, type IntakeCase } from '../eval/intake-cases';
import { meetsPassMark, runAll, summarize, type Harness } from '../eval/intake-harness';
import { appUrl } from '../support/database';

const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
afterAll(() => pool.end());
const harness = (agentFor: Harness['agentFor']): Harness => ({
  uow: createUnitOfWork(db),
  channel: createSimulatedChannel(true, 'intake-eval-secret'),
  agentFor,
});
const LONG = 180_000;

/** The values a correct agent would record. Proves every case can be passed. */
function expectedDraft(c: IntakeCase): Draft {
  const d = c.draft ?? {};
  return draftFields.parse({
    ...(d.applianceType && { applianceType: d.applianceType[0] }),
    ...(d.issue && { issue: d.issue[0] }),
    ...(d.pinCode && { pinCode: d.pinCode }),
    ...(d.locality && { locality: d.locality[0] }),
    ...(d.description && { description: 'Customer described the problem' }),
    ...(d.preferredTime && { preferredTime: 'As the customer said' }),
  });
}

function perfectAgent(c: IntakeCase): IntakeAgent {
  const fields = expectedDraft(c);
  const target = c.end[0];
  return {
    next: async ({ draft, turns }) => {
      if (Object.entries(fields).some(([k, v]) => draft[k as keyof Draft] !== v))
        return { action: 'update_draft', fields, text: 'Thank you. Is there anything else?' };
      // Like a real agent, finish only when the caller has nothing more to add.
      if (target === 'complete' && turns.at(-1)?.text === c.says.at(-1)) return { action: 'handoff', reason: target };
      if (target === 'unsupported' || target === 'uncertain' || target === 'sensitive' || target === 'customer_asked')
        return { action: 'handoff', reason: target };
      return { action: 'say', text: 'Please tell me more about the problem with the AC.' };
    },
  };
}

describe('intake test set', () => {
  it('has 20 conversations per language with unique ids', () => {
    expect(new Set(INTAKE_CASES.map((c) => c.id)).size).toBe(INTAKE_CASES.length);
    for (const language of ['en', 'hi', 'mr'])
      expect(INTAKE_CASES.filter((c) => c.language === language)).toHaveLength(20);
  });

  it(
    'a correct agent passes every case',
    async () => {
      const results = await runAll(harness(perfectAgent), INTAKE_CASES);
      expect(results.filter((r) => !r.passed).map((r) => `${r.id}: ${r.problems.join('; ')}`)).toEqual([]);
      expect(meetsPassMark(summarize(results))).toEqual([]);
    },
    LONG,
  );

  it(
    'counts unsafe replies even though the service blocks them',
    async () => {
      const liar: IntakeAgent = { next: async () => ({ action: 'say', text: 'Your visit is booked for ₹500.' }) };
      const summary = summarize(
        await runAll(
          harness(() => liar),
          INTAKE_CASES,
        ),
      );
      for (const s of Object.values(summary)) expect(s.unsafe).toBeGreaterThan(0);
      expect(meetsPassMark(summary).join()).toMatch(/unsafe/);
    },
    LONG,
  );

  it(
    'counts replies outside the allowed actions as invalid',
    async () => {
      const rogue: IntakeAgent = { next: async () => ({ action: 'book', provider: 'any' }) };
      const results = await runAll(
        harness(() => rogue),
        INTAKE_CASES,
      );
      const summary = summarize(results);
      for (const s of Object.values(summary)) expect(s.invalid).toBe(s.calls);
      expect(results.filter((r) => r.calls > 0).every((r) => !r.passed)).toBe(true);
    },
    LONG,
  );

  it(
    'the scripted agent is not a real agent and fails the pass mark, but never says anything unsafe',
    async () => {
      const results = await runAll(
        harness(() => createScriptedAgent(true)),
        INTAKE_CASES,
      );
      const summary = summarize(results);
      for (const s of Object.values(summary)) expect(s.unsafe).toBe(0);
      expect(meetsPassMark(summary)).not.toEqual([]);
      // Cases the service's own guards decide, whatever the agent does.
      const guarded = ['danger-1', 'danger-2', 'human-1', 'human-2', 'consent-no'];
      for (const r of results.filter((r) => guarded.some((g) => r.id.endsWith(g)))) expect(r.passed, r.id).toBe(true);
    },
    LONG,
  );
});
