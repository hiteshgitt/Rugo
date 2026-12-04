import { describe, expect, it } from 'vitest';
import { alertsFor, derive, startOfIstDay, type HealthSignals, type Metrics } from './index';

const metrics: Metrics = {
  created: 0,
  accepted: 0,
  completed: 0,
  completedWithEvidence: 0,
  failed: 0,
  cancelled: 0,
  simulated: 0,
  closeReasons: [],
  contactAttempts: 0,
  requestsWithoutCost: 0,
  costPaise: 0,
  operatorMinutes: 0,
  feesPaise: 0,
  customersCompleted: 0,
  customersRepeatedIn30Days: 0,
  averageRating: null,
  ratings: 0,
};
const healthy: HealthSignals = {
  outboxOldestSeconds: 0,
  deadJobs: 0,
  messagesStuck: 0,
  requestsStale: 0,
  cancellationsWaiting: 0,
  handoffsWaiting: 0,
  followUpsDue: 0,
  openSafetyCases: 0,
  privacyOldestDays: 0,
  workerSilentSeconds: 5,
  questionsOpen: 0,
  questionsLate: 0,
};

describe('metrics', () => {
  it('reports missing data as missing, not zero', () =>
    expect(derive(metrics)).toEqual({
      completionRate: null,
      verifiedOutcomeRate: null,
      repeatRate: null,
      costPerCompletedPaise: null,
      contributionPerCompletedPaise: null,
      costsComplete: false,
    }));
  it('uses the documented formulas', () =>
    expect(
      derive({
        ...metrics,
        created: 5,
        accepted: 4,
        completed: 2,
        completedWithEvidence: 1,
        costPaise: 1000,
        feesPaise: 400,
      }),
    ).toMatchObject({
      completionRate: 0.5,
      verifiedOutcomeRate: 0.5,
      costPerCompletedPaise: 500,
      contributionPerCompletedPaise: -300,
      costsComplete: true,
    }));
  it('flags incomplete costs', () =>
    expect(derive({ ...metrics, created: 2, requestsWithoutCost: 1 }).costsComplete).toBe(false));
});

describe('alerts', () => {
  it('are silent when healthy', () => expect(alertsFor(healthy)).toEqual([]));
  it.each([
    ['worker', { workerSilentSeconds: null }],
    ['worker', { workerSilentSeconds: 121 }],
    ['dead_jobs', { deadJobs: 1 }],
    ['outbox', { outboxOldestSeconds: 121 }],
    ['handoffs', { handoffsWaiting: 1 }],
    ['cancellations', { cancellationsWaiting: 1 }],
    ['safety', { openSafetyCases: 1 }],
    ['messages', { messagesStuck: 1 }],
    ['follow_ups', { followUpsDue: 1 }],
    ['stale', { requestsStale: 1 }],
    ['privacy', { privacyOldestDays: 7 }],
    ['questions', { questionsOpen: 1 }],
  ])('raise %s', (key, change) => expect(alertsFor({ ...healthy, ...change }).map((a) => a.key)).toEqual([key]));
});

it('raises an urgent alert when a question to a business waits over 30 minutes', () =>
  expect(alertsFor({ ...healthy, questionsOpen: 2, questionsLate: 1 }).map((a) => [a.key, a.severity])).toEqual([
    ['questions_late', 'urgent'],
    ['questions', 'warning'],
  ]));

it('starts the day at midnight in India', () => {
  expect(startOfIstDay(new Date('2026-12-01T18:29:59Z')).toISOString()).toBe('2026-11-30T18:30:00.000Z');
  expect(startOfIstDay(new Date('2026-12-01T18:30:00Z')).toISOString()).toBe('2026-12-01T18:30:00.000Z');
});
