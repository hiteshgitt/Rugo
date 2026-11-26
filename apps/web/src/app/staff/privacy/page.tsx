import { can } from '@rugo/core';
import { redirect } from 'next/navigation';
import { humanise } from '../../../components/form-parts';
import { PrivacyActions } from '../../../components/operations-forms';
import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });

export default async function PrivacyPage() {
  const { session, ctx } = await requireStaffPage();
  if (!can(ctx.actor, 'privacy:manage')) redirect('/staff');
  const requests = await container().privacy.list(ctx);
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="mb-6 text-2xl font-semibold">Privacy requests</h1>
      {requests.length === 0 && <p>No privacy requests.</p>}
      {requests.map((p) => (
        <section aria-label={`${humanise(p.kind)} ${p.id.slice(0, 8)}`} className="panel" key={p.id}>
          <h2 className="mb-2 font-semibold">
            {humanise(p.kind)}, {when.format(p.createdAt)} <span className="badge">{humanise(p.state)}</span>
          </h2>
          <p className="mb-3">
            Customer {p.customerId.slice(0, 8)}. Identity check: {p.identityEvidenceRef}.
            {p.reason ? ` ${humanise(p.reason)}.` : ''}
          </p>
          {p.state === 'OPEN' && <PrivacyActions id={p.id} kind={p.kind} />}
        </section>
      ))}
    </>
  );
}
