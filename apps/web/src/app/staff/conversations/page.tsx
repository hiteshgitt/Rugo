import Link from 'next/link';
import { humanise } from '../../../components/form-parts';
import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export default async function ConversationsPage() {
  const { session, ctx } = await requireStaffPage();
  const conversations = await container().conversations.list(ctx);
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="mb-6 text-2xl font-semibold">Conversations</h1>
      {conversations.length === 0 && <p>No conversations. No real phone or messaging channel is connected.</p>}
      <ul className="divide-y divide-ink/20">
        {conversations.map((c) => (
          <li key={c.id}>
            <Link className="flex flex-wrap gap-x-4 gap-y-1 py-3" href={`/staff/conversations/${c.id}`}>
              <span className="underline">
                {humanise(c.channel)}, {when.format(c.startedAt)}
              </span>
              <span className="badge">{humanise(c.state)}</span>
              {c.handoffReason && <span>{humanise(c.handoffReason)}</span>}
              {c.provider === 'simulated' && <span className="badge">Simulated</span>}
              {c.provider === 'app' && <span className="badge">App</span>}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
