import { AppError, can, CLOSE_REASONS, currentConsents, isEditable, nextStates } from '@rugo/core';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { humanise } from '../../../../components/form-parts';
import { AttemptForm, RequestActions } from '../../../../components/request-actions';
import { RequirementsForm } from '../../../../components/requirements-form';
import { StaffNav } from '../../../../components/staff-nav';
import { container } from '../../../../server/container';
import { requireStaffPage } from '../../../../server/session';

const STATUS_TEXT = {
  discovered: 'Found, not contacted',
  attempted: 'Contact attempted, not reached',
  contacted: 'Contacted by an operator',
  simulated_contact: 'Simulated contact only',
} as const;
const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { session, ctx } = await requireStaffPage();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const detail = await container()
    .requests.get(ctx, id.data)
    .catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'NOT_FOUND') notFound();
      throw error;
    });
  const { request, capability, candidates, events, notes, approvalValid } = detail;
  const consents = currentConsents(detail.consents);
  const write = can(ctx.actor, 'request:write');
  const facts = {
    Service: capability ? `${humanise(capability.category)}, ${capability.city}` : 'Unknown',
    'AC type': humanise(request.requirements.applianceType),
    Problem: humanise(request.requirements.issue),
    Description: request.requirements.description,
    Area: `${request.requirements.locality}, ${request.requirements.pinCode}`,
    'Preferred time': request.requirements.preferredTime,
    'Provider contact consent': humanise(consents.provider_contact ?? 'not given'),
    'Scope approval': approvalValid ? 'Approved for this exact scope' : 'Not approved',
    ...(request.closeReason ? { 'Close reason': humanise(request.closeReason) } : {}),
  };
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="text-2xl font-semibold">
        {request.reference} <span className="badge">{humanise(request.state)}</span>
      </h1>
      <dl className="my-6 grid gap-x-6 gap-y-2 sm:grid-cols-[12rem_1fr]">
        {Object.entries(facts).map(([k, v]) => (
          <div className="contents" key={k}>
            <dt className="font-medium">{k}</dt>
            <dd className="mb-2 break-words sm:mb-0">{v}</dd>
          </div>
        ))}
      </dl>
      {write && (
        <RequestActions
          closeReasons={[...CLOSE_REASONS]}
          feePaise={capability?.executionFeePaise ?? 0}
          id={request.id}
          next={[...nextStates(request.state)]}
          state={request.state}
          version={request.version}
        />
      )}
      {write && isEditable(request.state) && (
        <RequirementsForm
          id={request.id}
          key={request.version}
          value={request.requirements}
          version={request.version}
        />
      )}
      <h2 className="mb-3 text-xl font-semibold">Providers</h2>
      {candidates.length === 0 && <p className="mb-6">No providers found yet.</p>}
      {candidates.map(({ business, status, attempts }) => (
        <section aria-label={business.name} className="panel" key={business.id}>
          <h3 className="font-semibold">
            {business.name} {business.simulated && <span className="badge">Simulated, not a real business</span>}
          </h3>
          <p>
            <strong>{STATUS_TEXT[status]}</strong>
          </p>
          <p>
            Trust: {humanise(business.trust)}. Source: {business.source.name},{' '}
            {when.format(business.source.retrievedAt)}.
          </p>
          {!business.simulated && <p>Phone: {business.phone}</p>}
          {business.doNotContact && <p className="text-danger">Asked not to be contacted.</p>}
          <ul className="my-2 list-disc pl-5">
            {attempts.map((a) => (
              <li key={a.id}>
                {when.format(a.occurredAt)}: {humanise(a.outcome)}
                {a.simulated && ' (simulated)'}
              </li>
            ))}
          </ul>
          {write && request.state === 'SOURCING' && !business.doNotContact && (
            <AttemptForm businessId={business.id} requestId={request.id} simulated={business.simulated} />
          )}
        </section>
      ))}
      <h2 className="mt-8 mb-3 text-xl font-semibold">Notes</h2>
      {notes.length === 0 ? (
        <p>No notes.</p>
      ) : (
        <ul>
          {notes.map((n) => (
            <li className="mb-2 break-words" key={n.id}>
              {when.format(n.createdAt)}: {n.body}
            </li>
          ))}
        </ul>
      )}
      <h2 className="mt-8 mb-3 text-xl font-semibold">History</h2>
      <ol>
        {events.map((e) => (
          <li className="mb-1" key={e.id}>
            {when.format(e.occurredAt)}: {humanise(e.type.replace('.', ' '))}
            {e.payload.to ? ` to ${humanise(String(e.payload.to))}` : ''}
          </li>
        ))}
      </ol>
    </>
  );
}
