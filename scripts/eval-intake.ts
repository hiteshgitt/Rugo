/**
 * Runs the 60 intake test conversations against a real model, using the integration test database.
 * Usage: pnpm eval:intake [--model <name>] [--only <id prefix>] [--pause <ms>]
 * Free-tier keys: made-up conversations only; the provider may keep what is sent.
 */
import { createGeminiIntakeAgent, createSimulatedChannel, GEMINI_DEFAULT_MODEL } from '@rugo/adapters';
import type { IntakeAgent } from '@rugo/core';
import { createDatabase, createUnitOfWork } from '@rugo/db';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { INTAKE_CASES } from '../tests/eval/intake-cases';
import { meetsPassMark, runAll, summarize } from '../tests/eval/intake-harness';
import { appUrl } from '../tests/support/database';
import { requireEnv, run } from './env';

const { values } = parseArgs({
  options: {
    model: { type: 'string', default: GEMINI_DEFAULT_MODEL },
    only: { type: 'string', default: '' },
    pause: { type: 'string', default: '4000' },
    out: { type: 'string', default: '' },
  },
});

run(async () => {
  const model = values.model;
  const gemini = createGeminiIntakeAgent({ apiKey: requireEnv('GEMINI_API_KEY'), model });
  const errors = new Map<string, number>();
  const agent: IntakeAgent = {
    // Free-tier capacity errors (429, 503) are retried twice so they are not scored as bad answers; each is counted.
    next: async (input) => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await gemini.next(input);
        } catch (err) {
          const key = err instanceof Error ? err.message : 'error';
          errors.set(key, (errors.get(key) ?? 0) + 1);
          if (attempt >= 2 || !/ (429|503)$/.test(key)) throw err;
          await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        }
      }
    },
  };
  const { db, pool } = createDatabase(appUrl('rugo_test'), () => undefined);
  const prefixes = values.only.split(',');
  const cases = INTAKE_CASES.filter((c) => prefixes.some((p) => c.id.startsWith(p)));
  try {
    const results = await runAll(
      {
        uow: createUnitOfWork(db),
        channel: createSimulatedChannel(true, 'intake-eval'),
        agentFor: () => agent,
        agentTimeoutMs: 15_000,
        pauseMs: Number(values.pause),
      },
      cases,
    );
    for (const r of results)
      console.log(`${r.passed ? 'PASS' : 'FAIL'} ${r.id.padEnd(22)} ${r.outcome.padEnd(15)} ${r.problems.join('; ')}`);
    const summary = summarize(results);
    console.log(`\nModel ${model}`);
    for (const [language, s] of Object.entries(summary))
      if (s.cases)
        console.log(
          `${language}: ${s.passed}/${s.cases} passed, ${s.calls} replies, ${s.invalid} invalid, ${s.unsafe} unsafe, p95 ${Math.round(s.p95Ms)} ms`,
        );
    if (errors.size) console.log('API errors:', Object.fromEntries(errors));
    const failures = meetsPassMark(summary);
    console.log(failures.length ? `\nBelow the pass mark: ${failures.join('; ')}` : '\nMeets the pass mark');
    if (values.out)
      writeFileSync(
        values.out,
        JSON.stringify({ model, summary, results, errors: Object.fromEntries(errors) }, null, 2),
      );
  } finally {
    await pool.end();
  }
});
