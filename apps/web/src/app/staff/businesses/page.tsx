import { can } from '@rugo/core';
import { NewBusinessForm, VerificationForm } from '../../../components/business-forms';
import { humanise } from '../../../components/form-parts';
import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

export default async function BusinessesPage() {
  const { session, ctx } = await requireStaffPage();
  const businesses = await container().discovery.listBusinesses(ctx);
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="mb-6 text-2xl font-semibold">Providers</h1>
      {can(ctx.actor, 'business:write') && <NewBusinessForm />}
      {businesses.length === 0 && <p>No providers recorded.</p>}
      <ul className="divide-y divide-ink/20">
        {businesses.map((b) => (
          <li className="py-3" key={b.id}>
            <strong>{b.name}</strong> {b.simulated && <span className="badge">Simulated, not a real business</span>}
            <p>
              {humanise(b.category)}, {b.locality ? `${b.locality}, ` : ''}
              {b.city}. Trust: {humanise(b.trust)}.{b.doNotContact && ' Do not contact.'}
            </p>
            {!b.simulated && can(ctx.actor, 'business:verify') && <VerificationForm id={b.id} />}
          </li>
        ))}
      </ul>
    </>
  );
}
