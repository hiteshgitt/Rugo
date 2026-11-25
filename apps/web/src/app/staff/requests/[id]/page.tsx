import { AppError, can, CLOSE_REASONS, currentConsents, isEditable, nextStates } from '@rugo/core';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { humanise } from '../../../../components/form-parts';
import { AttemptForm, RequestActions } from '../../../../components/request-actions';
import { FulfilmentPanel } from '../../../../components/fulfilment-panel';
import { CostForm, OpenPrivacyForm } from '../../../../components/operations-forms';
import { MessagePanel } from '../../../../components/message-panel';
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
const CONTACT_STATES = ['SOURCING', 'OPTIONS_READY', 'PURCHASE_APPROVED', 'FULFILLING'];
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
  const messages = await container().messaging.list(ctx, id.data);
  const { quotes, booking, cases } = await container().fulfilment.overview(ctx, id.data);
  const { request, capability, candidates, events, notes, approvalValid } = detail;
  const consents = currentConsents(detail.consents);
  const write = can(ctx.actor, 'request:write');
  const nameOf = (businessId: string) =>
    candidates.find((c) => c.business.id === businessId)?.business.name ?? 'Provider';
  const rupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`;
  const reached = (purpose: string, outcomes: string[], businessId?: string, since?: Date) =>
    candidates
      .filter((c) => !businessId || c.business.id === businessId)
      .flatMap((c) =>
        c.attempts
          .filter((a) => a.purpose === purpose && outcomes.includes(a.outcome) && (!since || a.occurredAt >= since))
          .map((a) => ({
            value: a.id,
            businessId: c.business.id,
            label: `${c.business.name}, ${humanise(a.outcome)}, ${when.format(a.occurredAt)}`,
          })),
      )
      .reverse();
  const approvedQuote = quotes.find((q) => q.id === booking?.quoteId);
  const openCases = cases.filter((c) => c.state === 'OPEN');
  const facts = {
    Service: capability ? `${humanise(capability.category)}, ${capability.city}` : 'Unknown',
    'AC type': humanise(request.requirements.applianceType),
    Problem: humanise(request.requirements.issue),
    Description: request.requirements.description,
    Area: `${request.requirements.locality}, ${request.requirements.pinCode}`,
    'Preferred time': request.requirements.preferredTime,
    'Provider contact consent': humanise(consents.provider_contact ?? 'not given'),
    'Scope approval': approvalValid ? 'Approved for this exact scope' : 'Not approved',
    ...(booking
      ? {
          Booking: `${humanise(booking.state)}${booking.simulated ? ' (simulated)' : ''}, ${nameOf(booking.businessId)}${
            booking.appointmentStart ? `, ${when.format(booking.appointmentStart)}` : ''
          }`,
        }
      : {}),
    ...(openCases.length ? { 'Open support cases': String(openCases.length) } : {}),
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
          closeReasons={CLOSE_REASONS.filter((r) => r !== 'service_not_delivered')}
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
      <h2 className="mb-3 text-xl font-semibold">Quotes and booking</h2>
      {quotes.length === 0 && <p className="mb-6">No quotes recorded.</p>}
      <ul className="mb-6">
        {quotes.map((q) => (
          <li className="mb-2 break-words" key={q.id}>
            {nameOf(q.businessId)}: {rupees(q.totalPaise)}, {q.includes}. Valid until {when.format(q.expiresAt)}.{' '}
            <span className="badge">
              {q.current ? 'Current' : q.status === 'withdrawn' ? 'Withdrawn' : 'Not current'}
            </span>{' '}
            {q.simulated && <span className="badge">Simulated</span>}
          </li>
        ))}
      </ul>
      {write && (
        <FulfilmentPanel
          approvedTotal={approvedQuote ? rupees(approvedQuote.totalPaise) : null}
          bookingContacts={
            booking
              ? reached('enquiry', ['reached', 'refused', 'opted_out'], booking.businessId, booking.createdAt)
              : []
          }
          bookingState={booking?.state ?? null}
          canResolve={can(ctx.actor, 'case:resolve')}
          cancelContacts={booking ? reached('cancel_booking', ['reached', 'refused'], booking.businessId) : []}
          contacts={reached('enquiry', ['reached'])}
          id={request.id}
          openCases={openCases.map((c) => ({ value: c.id, label: humanise(c.category) }))}
          quotes={quotes
            .filter((q) => q.current)
            .map((q) => ({ id: q.id, hash: q.hash, label: `${nameOf(q.businessId)}, ${rupees(q.totalPaise)}` }))}
          state={request.state}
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
          {write &&
            !business.doNotContact &&
            (CONTACT_STATES.includes(request.state) ||
              (booking?.state === 'CANCEL_REQUESTED' && booking.businessId === business.id)) && (
              <AttemptForm
                businessId={business.id}
                purpose={
                  booking?.state === 'CANCEL_REQUESTED' && booking.businessId === business.id
                    ? 'cancel_booking'
                    : 'enquiry'
                }
                requestId={request.id}
                simulated={business.simulated}
              />
            )}
        </section>
      ))}
      <h2 className="mt-8 mb-3 text-xl font-semibold">Messages</h2>
      {messages.length === 0 && <p className="mb-4">No messages.</p>}
      <ul className="mb-4">
        {messages.map((m) => (
          <li key={m.id}>
            {when.format(m.createdAt)}: {humanise(m.template)} by {m.channel === 'sms' ? 'SMS' : 'WhatsApp'},{' '}
            {humanise(m.state)}
            {m.reason ? ` (${humanise(m.reason)})` : ''}
            {m.simulated ? ' (simulated, nothing was sent)' : ''}
          </li>
        ))}
      </ul>
      {write && <MessagePanel requestId={request.id} />}
      {write && <CostForm requestId={request.id} />}
      {write && <OpenPrivacyForm customerId={request.customerId} />}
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
