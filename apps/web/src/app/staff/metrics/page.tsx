import { can } from '@rugo/core';
import { redirect } from 'next/navigation';
import { humanise } from '../../../components/form-parts';
import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

const percent = (v: number | null) => (v === null ? 'Not enough data' : `${(v * 100).toFixed(0)}%`);
const rupees = (v: number | null) => (v === null ? 'Not enough data' : `₹${(v / 100).toFixed(2)}`);

export default async function MetricsPage() {
  const { session, ctx } = await requireStaffPage();
  if (!can(ctx.actor, 'metrics:read')) redirect('/staff');
  const m = await container().insights.metrics(ctx, 30);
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
      <h1 className="text-2xl font-semibold">Last 30 days</h1>
      <p className="my-4">
        Real requests only. {m.simulated} simulated request(s) left out. Small numbers move a lot: read the counts
        first.
      </p>
      {!m.derived.costsComplete && (
        <p className="mb-4">
          {m.requestsWithoutCost} request(s) have no cost recorded, so cost and contribution are incomplete.
        </p>
      )}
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
