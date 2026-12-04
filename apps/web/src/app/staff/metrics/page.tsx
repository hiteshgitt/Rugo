import { can } from '@rugo/core';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { humanise } from '../../../components/form-parts';
import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

const percent = (v: number | null) => (v === null ? 'Not enough data' : `${(v * 100).toFixed(0)}%`);
const rupees = (v: number | null) => (v === null ? 'Not enough data' : `₹${(v / 100).toFixed(2)}`);

const SOURCES: Record<string, string> = {
  shop: 'Businesses themselves (their page or a call)',
  listed: 'Rate cards businesses sent',
  bill: 'Bills customers shared',
  online: 'Online shops',
};

function Table({ rows }: { rows: [string, string][] }) {
  return (
    <table className="w-full text-left">
      <tbody>
        {rows.map(([label, value]) => (
          <tr className="border-t border-ink/20" key={label}>
            <th className="py-2 pr-4 font-normal" scope="row">
              {label}
            </th>
            <td className="py-2 font-medium">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function MetricsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const { session, ctx } = await requireStaffPage();
  if (!can(ctx.actor, 'metrics:read')) redirect('/staff');
  const days = (await searchParams).days === '7' ? 7 : 30;
  const { insights } = container();
  const [m, p] = await Promise.all([insights.metrics(ctx, days), insights.pilot(ctx, days)]);
  const q = p.questions;
  const minutes = (v: number | null) =>
    v === null ? 'Not enough data' : v < 90 ? `${v} min` : `${(v / 60).toFixed(1)} hours`;
  const pilotRows: [string, string][] = [
    ['Calls in the app', String(p.calls.app)],
    ['Calls on the phone line', String(p.calls.phone)],
    [
      'Calls where the caller asked a business something',
      `${p.calls.withQuestion} (${percent(p.derived.questionRate)})`,
    ],
    ['Questions typed in the app (no call)', String(p.calls.typed)],
    ['Questions to businesses (from calls and typed)', String(q.asked)],
    ['Answered', `${q.answered} (${percent(p.derived.answerRate)})`],
    ['Could not reach the business', String(q.unreachable)],
    ['Still waiting', String(q.open)],
    ['Typical time to an answer (median)', minutes(q.medianMinutes)],
    ['Took over 30 minutes, or still waiting that long', String(q.over30Minutes)],
  ];
  const whoRows: [string, string][] = [
    ['The business, on its own Rugo page', `${q.byShop} (${percent(p.derived.shopShare)} of answers)`],
    ['Staff, after phoning', String(q.byStaff)],
    ["Of those, from Rugo's AI call (checked by staff)", String(q.byStaffFromAi)],
  ];
  const r = p.ratings;
  const ratingRows: [string, string][] = [
    ['Answers customers rated', String(r.helpful + r.wrong)],
    ['Helpful', `${r.helpful} (${percent(p.derived.helpfulRate)})`],
    ['Wrong or out of date (price hidden)', String(r.wrong)],
    ['Helpful, when the business answered itself', `${percent(p.derived.shopHelpfulRate)} of ${r.shopRated}`],
    ['Helpful, when staff answered', `${percent(p.derived.staffHelpfulRate)} of ${r.staffRated}`],
  ];
  const shopRows: [string, string][] = [
    ['Businesses invited', String(p.shops.invited)],
    ['Businesses that answered at least once', String(p.shops.answeredOnce)],
    ['Businesses on Telegram now', String(p.shops.onTelegram)],
  ];
  const rows: [string, string][] = [
    ['Requests', String(m.created)],
    ['Accepted (customer approved the work)', String(m.accepted)],
    ['Completed', String(m.completed)],
    ['Failed', String(m.failed)],
    ['Cancelled', String(m.cancelled)],
    ['Completion rate (completed ÷ accepted)', percent(m.derived.completionRate)],
    ['Completed with customer evidence', percent(m.derived.verifiedOutcomeRate)],
    ['Customers returning within 30 days', percent(m.derived.repeatRate)],
    ['Provider contact attempts', String(m.contactAttempts)],
    ['Operator minutes recorded', String(m.operatorMinutes)],
    ['Cost recorded', rupees(m.costPaise)],
    ['Cost per completed request', rupees(m.derived.costPerCompletedPaise)],
    ['Rugo fees', rupees(m.feesPaise)],
    ['Contribution per completed request', rupees(m.derived.contributionPerCompletedPaise)],
    [
      'Average rating',
      m.averageRating === null ? 'Not enough data' : `${m.averageRating.toFixed(1)} from ${m.ratings}`,
    ],
  ];
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="text-2xl font-semibold">Last {days} days</h1>
      <nav aria-label="Period" className="my-2 flex gap-4">
        {[7, 30].map((d) =>
          d === days ? (
            <span className="font-semibold" key={d}>
              {d} days
            </span>
          ) : (
            <Link className="underline" href={`/staff/metrics?days=${d}`} key={d}>
              {d} days
            </Link>
          ),
        )}
      </nav>
      <h2 className="mt-6 mb-2 text-xl font-semibold">Calls and questions to businesses</h2>
      <p className="mb-2 text-sm">
        Real calls only (staff voice tests left out). App sign-ins with test numbers still count while they are on.
      </p>
      <Table rows={pilotRows} />
      <h2 className="mt-8 mb-2 text-xl font-semibold">Who answered</h2>
      <Table rows={whoRows} />
      <h2 className="mt-8 mb-2 text-xl font-semibold">What customers said about answers</h2>
      <Table rows={ratingRows} />
      {p.wrongShops.length > 0 && (
        <>
          <h3 className="mt-4 mb-1 font-semibold">Marked wrong more than once: check these businesses</h3>
          <ul>
            {p.wrongShops.map((w) => (
              <li key={w.shop}>
                {w.shop}: {w.wrong}
              </li>
            ))}
          </ul>
        </>
      )}
      <h2 className="mt-8 mb-2 text-xl font-semibold">Businesses</h2>
      <Table rows={shopRows} />
      <h2 className="mt-8 mb-2 text-xl font-semibold">Prices added</h2>
      {p.prices.length === 0 ? (
        <p>None.</p>
      ) : (
        <Table rows={p.prices.map((x): [string, string] => [SOURCES[x.source] ?? x.source, String(x.count)])} />
      )}
      <h2 className="mt-8 mb-2 text-xl font-semibold">Service requests</h2>
      <p className="my-4">
        Real requests only. {m.simulated} simulated request(s) left out. Small numbers move a lot: read the counts
        first.
      </p>
      {!m.derived.costsComplete && (
        <p className="mb-4">
          {m.requestsWithoutCost} request(s) have no cost recorded, so cost and contribution are incomplete.
        </p>
      )}
      <Table rows={rows} />
      <h2 className="mt-8 mb-2 text-xl font-semibold">Why requests closed early</h2>
      {m.closeReasons.length === 0 ? (
        <p>None.</p>
      ) : (
        <ul>
          {m.closeReasons.map((r) => (
            <li key={r.reason}>
              {humanise(r.reason)}: {r.count}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
