import { can } from '@rugo/core';
import Link from 'next/link';
import { humanise } from '../../components/form-parts';
import { StaffNav } from '../../components/staff-nav';
import { container } from '../../server/container';
import { requireStaffPage } from '../../server/session';

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { session, ctx } = await requireStaffPage();
  const open = (await searchParams).view !== 'closed';
  const requests = await container().requests.list(ctx, { open });
  const due = new Set(await container().fulfilment.followUpsDue(ctx));
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <h1 className="text-2xl font-semibold">{open ? 'Open requests' : 'Closed requests'}</h1>
        <Link className="underline" href={open ? '/staff?view=closed' : '/staff'}>
          {open ? 'Show closed' : 'Show open'}
        </Link>
        {can(ctx.actor, 'request:write') && (
          <Link className="button ml-auto" href="/staff/requests/new">
            New request
          </Link>
        )}
      </div>
      {requests.length === 0 ? (
        <p>{open ? 'No open requests.' : 'No closed requests.'}</p>
      ) : (
        <ul className="divide-y divide-ink/20 border-y border-ink/20">
          {requests.map((r) => (
            <li key={r.id}>
              <Link className="flex flex-wrap gap-x-4 gap-y-1 py-3" href={`/staff/requests/${r.id}`}>
                <span className="font-medium underline">{r.reference}</span>
                <span className="badge">{humanise(r.state)}</span>
                {due.has(r.id) && <span className="badge">Follow-up due</span>}
                <span>
                  {humanise(r.requirements.issue)}, {r.requirements.locality}
                </span>
                <span className="ml-auto">
                  {r.assignedTo === null ? 'Unassigned' : r.assignedTo === ctx.actor.id ? 'Mine' : 'Assigned'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
