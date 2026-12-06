import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { SafeMetadata, UnitOfWork } from '../../shared/ports';
import type { OpsMark, WorkerSetup } from './readiness';
import { assertCan } from '../access/permissions';

export const costInput = z.strictObject({
  kind: z.enum(['telephony', 'ai', 'messaging', 'human_time', 'travel', 'refund', 'other']),
  amountPaise: z.int().min(0).max(10_000_000),
  minutes: z.int().min(0).max(1_440),
  evidenceRef: z.string().regex(/^[A-Za-z][A-Za-z0-9:_-]{0,99}$/),
});

/** Counts over real requests only. Simulated ones are reported separately and never mixed in. */
export interface Metrics {
  created: number;
  accepted: number;
  completed: number;
  completedWithEvidence: number;
  failed: number;
  cancelled: number;
  simulated: number;
  closeReasons: { reason: string; count: number }[];
  contactAttempts: number;
  requestsWithoutCost: number;
  costPaise: number;
  operatorMinutes: number;
  feesPaise: number;
  customersCompleted: number;
  customersRepeatedIn30Days: number;
  averageRating: number | null;
  ratings: number;
}
/** How the pilot is going: calls, questions to businesses and who answered them. Counts only, no personal data. */
export interface PilotMetrics {
  /** `typed`: questions typed in the app (not calls). */
  calls: { app: number; phone: number; withQuestion: number; typed: number };
  questions: {
    asked: number;
    answered: number;
    unreachable: number;
    open: number;
    /** Answered by the business itself on its Rugo page. */
    byShop: number;
    /** Answered by staff, after phoning. */
    byStaff: number;
    /** Of those, where Rugo's AI had phoned and staff checked its answer. */
    byStaffFromAi: number;
    /** Median minutes from question to answer, for those answered. */
    medianMinutes: number | null;
    /** Answered after 30 minutes, or still waiting longer than that. */
    over30Minutes: number;
  };
  shops: { invited: number; answeredOnce: number; onTelegram: number };
  /** Customers' verdicts on answers, split by who answered. */
  ratings: {
    helpful: number;
    wrong: number;
    shopHelpful: number;
    shopRated: number;
    staffHelpful: number;
    staffRated: number;
  };
  /** Businesses whose answers customers marked wrong more than once: check them. Business names, no customers. */
  wrongShops: { shop: string; wrong: number }[];
  prices: { source: 'shop' | 'online' | 'listed' | 'bill'; count: number }[];
}

const ratio = (a: number, b: number): number | null => (b === 0 ? null : a / b);
const HOUR_MS = 3_600_000;
const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);

/** The Monday message: counts and shares only. Business names appear only for those marked wrong (to check). */
export function weeklySummary(p: PilotMetrics & { derived: Record<string, number | null> }): string {
  const q = p.questions;
  const lines = [
    'Rugo: last 7 days',
    `Calls: ${p.calls.app} in the app, ${p.calls.phone} on the phone line. Typed questions: ${p.calls.typed}.`,
    `Questions to businesses: ${q.asked}. Answered ${q.answered} (${pct(p.derived.answerRate ?? null)}), could not reach ${q.unreachable}, waiting ${q.open}.`,
    `Answered by the business itself: ${q.byShop} (${pct(p.derived.shopShare ?? null)}). By staff: ${q.byStaff}.`,
    `Typical time to an answer: ${q.medianMinutes === null ? '–' : `${q.medianMinutes} min`}. Over 30 minutes: ${q.over30Minutes}.`,
    `Customers said helpful: ${p.ratings.helpful}, wrong: ${p.ratings.wrong} (${pct(p.derived.helpfulRate ?? null)} helpful).`,
    `Businesses: ${p.shops.invited} invited, ${p.shops.answeredOnce} answered, ${p.shops.onTelegram} on Telegram.`,
  ];
  if (p.wrongShops.length) lines.push(`Check: ${p.wrongShops.map((w) => `${w.shop} (${w.wrong} wrong)`).join(', ')}.`);
  lines.push('Details: Staff > Metrics.');
  return lines.join('\n');
}

/** Formulas from the Technical Pack §13. Null means not enough data, never zero. */
export function derive(m: Metrics) {
  return {
    completionRate: ratio(m.completed, m.accepted),
    verifiedOutcomeRate: ratio(m.completedWithEvidence, m.completed),
    repeatRate: ratio(m.customersRepeatedIn30Days, m.customersCompleted),
    costPerCompletedPaise: ratio(m.costPaise, m.completed),
    contributionPerCompletedPaise: ratio(m.feesPaise - m.costPaise, m.completed),
    /** Costs are entered by hand, so margins are unreliable until every request has some. */
    costsComplete: m.created > 0 && m.requestsWithoutCost === 0,
  };
}

export interface HealthSignals {
  outboxOldestSeconds: number;
  deadJobs: number;
  messagesStuck: number;
  requestsStale: number;
  cancellationsWaiting: number;
  handoffsWaiting: number;
  followUpsDue: number;
  openSafetyCases: number;
  privacyOldestDays: number;
  workerSilentSeconds: number | null;
  /** Questions callers asked Rugo to put to a business (e.g. a hotel's rate tonight), not yet answered. */
  questionsOpen: number;
  /** Of those, how many have waited over 30 minutes. */
  questionsLate: number;
}

export interface Alert {
  key: string;
  severity: 'urgent' | 'warning';
  text: string;
  /** Sent again whenever its text changes (e.g. one more question waiting), not only when it starts. */
  resendOnChange?: boolean;
}

/** Thresholds are provisional; review them after the first concierge tasks. */
export function alertsFor(h: HealthSignals): Alert[] {
  const alerts: Alert[] = [];
  const add = (on: boolean, severity: Alert['severity'], key: string, text: string) => {
    if (on) alerts.push({ key, severity, text });
  };
  add(h.openSafetyCases > 0, 'urgent', 'safety', `${h.openSafetyCases} open safety or privacy case(s)`);
  add(
    h.workerSilentSeconds === null || h.workerSilentSeconds > 120,
    'urgent',
    'worker',
    'The background worker is not running',
  );
  add(h.deadJobs > 0, 'urgent', 'dead_jobs', `${h.deadJobs} background job(s) failed permanently`);
  add(h.outboxOldestSeconds > 120, 'urgent', 'outbox', 'Events are not being dispatched');
  add(
    h.handoffsWaiting > 0,
    'urgent',
    'handoffs',
    `${h.handoffsWaiting} caller(s) waiting over 10 minutes for a person`,
  );
  add(
    h.cancellationsWaiting > 0,
    'urgent',
    'cancellations',
    `${h.cancellationsWaiting} provider(s) not yet told about a cancellation`,
  );
  add(
    h.questionsLate > 0,
    'urgent',
    'questions_late',
    `${h.questionsLate} caller question(s) to a business waiting over 30 minutes`,
  );
  if (h.questionsOpen > 0)
    alerts.push({
      key: 'questions',
      severity: 'warning',
      text: `${h.questionsOpen} caller question(s) to a business to answer (Staff > Shop questions)`,
      resendOnChange: true,
    });
  add(h.messagesStuck > 0, 'warning', 'messages', `${h.messagesStuck} message(s) queued over 15 minutes`);
  add(h.followUpsDue > 0, 'warning', 'follow_ups', `${h.followUpsDue} appointment(s) need a follow-up`);
  add(h.requestsStale > 0, 'warning', 'stale', `${h.requestsStale} open request(s) unchanged for 48 hours`);
  add(h.privacyOldestDays >= 7, 'warning', 'privacy', 'A privacy request has been open for a week or more');
  return alerts;
}

export interface InsightRepository {
  metrics(since: Date): Promise<Metrics>;
  pilot(since: Date): Promise<PilotMetrics>;
  health(now: Date): Promise<HealthSignals>;
  addCost(c: z.infer<typeof costInput> & { requestId: string; recordedBy: string }): Promise<{ id: string }>;
  heartbeat(worker: string): Promise<void>;
  /** Facts about the deployment for the readiness page (settings only, never secrets). */
  mark(key: string, detail: SafeMetadata): Promise<void>;
  unmark(key: string): Promise<void>;
  marks(): Promise<OpsMark[]>;
}

export function createInsightService(uow: UnitOfWork, clock: () => Date = () => new Date()) {
  async function pilotFor(days: number) {
    const metrics = await uow.run((repos) => repos.insights.pilot(new Date(clock().getTime() - days * 86_400_000)));
    const q = metrics.questions;
    return {
      ...metrics,
      derived: {
        answerRate: ratio(q.answered, q.asked),
        /** Share of answers the business gave itself: work the free shop inbox took off the team. */
        shopShare: ratio(q.byShop, q.answered),
        questionRate: ratio(metrics.calls.withQuestion, metrics.calls.app + metrics.calls.phone),
        helpfulRate: ratio(metrics.ratings.helpful, metrics.ratings.helpful + metrics.ratings.wrong),
        shopHelpfulRate: ratio(metrics.ratings.shopHelpful, metrics.ratings.shopRated),
        staffHelpfulRate: ratio(metrics.ratings.staffHelpful, metrics.ratings.staffRated),
      },
    };
  }
  return {
    async metrics(ctx: RequestContext, days: number) {
      assertCan(ctx.actor, 'metrics:read');
      const metrics = await uow.run((repos) => repos.insights.metrics(new Date(clock().getTime() - days * 86_400_000)));
      return { ...metrics, derived: derive(metrics) };
    },
    /** Pilot numbers for the last `days` days. */
    async pilot(ctx: RequestContext, days: number) {
      assertCan(ctx.actor, 'metrics:read');
      return pilotFor(days);
    },
    /**
     * Monday from 9:00 India time: last week's pilot numbers for the alerts chat, once a week (the database remembers,
     * so restarts do not repeat it). Null at other times or once sent.
     */
    async weeklySummaryDue(): Promise<string | null> {
      const now = clock();
      const india = new Date(now.getTime() + 5.5 * HOUR_MS);
      if (india.getUTCDay() !== 1 || india.getUTCHours() < 9) return null;
      const week = india.toISOString().slice(0, 10);
      const due = await uow.run((repos) =>
        repos.limits.take(`weekly-summary:${week}`, new Date(now.getTime() - 8 * 86_400_000), 1),
      );
      return due ? weeklySummary(await pilotFor(7)) : null;
    },
    async health(ctx: RequestContext) {
      if (ctx.actor.type !== 'system') assertCan(ctx.actor, 'ops:read');
      const signals = await uow.run((repos) => repos.insights.health(clock()));
      return { signals, alerts: alertsFor(signals) };
    },
    heartbeat: (worker: string) => uow.run((repos) => repos.insights.heartbeat(worker)),
    /** The worker says what it has switched on, for the readiness page. */
    recordWorkerSetup: (setup: WorkerSetup) => uow.run((repos) => repos.insights.mark('worker-setup', setup)),
    recordCost(ctx: RequestContext, requestId: string, input: z.infer<typeof costInput>, key: string | null) {
      assertCan(ctx.actor, 'request:write');
      return runIdempotent(
        uow,
        { scope: `cost.add:${ctx.actor.id}:${requestId}`, key, request: input },
        async (repos) => {
          if (!(await repos.requests.find(requestId))) throw new AppError('NOT_FOUND', 'Request not found');
          const cost = await repos.insights.addCost({ ...input, requestId, recordedBy: ctx.actor.id });
          await repos.audit.append({
            actorType: ctx.actor.type,
            actorId: ctx.actor.id,
            action: 'cost.recorded',
            objectType: 'service_request',
            objectId: requestId,
            requestId: ctx.requestId,
            metadata: { costId: cost.id, kind: input.kind, amountPaise: input.amountPaise, minutes: input.minutes },
          });
          return cost;
        },
      );
    },
  };
}
export type InsightService = ReturnType<typeof createInsightService>;
