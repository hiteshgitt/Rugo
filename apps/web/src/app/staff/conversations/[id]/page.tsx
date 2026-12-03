import { AppError, can } from '@rugo/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ClaimButton } from '../../../../components/conversation-actions';
import { humanise } from '../../../../components/form-parts';
import { StaffNav } from '../../../../components/staff-nav';
import { container } from '../../../../server/container';
import { requireStaffPage } from '../../../../server/session';

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { session, ctx } = await requireStaffPage();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const {
    conversation: c,
    turns,
    appCustomer,
  } = await container()
    .conversations.get(ctx, id.data)
    .catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'NOT_FOUND') notFound();
      throw error;
    });
  const write = can(ctx.actor, 'request:write');
  const questions = await container().conversations.shopQuestions(ctx, { conversationId: c.id });
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="text-2xl font-semibold">
        {humanise(c.channel)} conversation <span className="badge">{humanise(c.state)}</span>{' '}
        {c.provider === 'simulated' && <span className="badge">Simulated</span>}
        {c.provider === 'app' && <span className="badge">App</span>}
      </h1>
      <p className="my-4">
        {c.handoffReason ? `Handed over: ${humanise(c.handoffReason)}. ` : ''}Consent to keep: {humanise(c.consent)}.{' '}
        {appCustomer
          ? `App call from a signed-in customer: ${appCustomer.displayName ?? 'name not given yet'}, verified number ${appCustomer.verifiedPhone ?? 'unknown'}.`
          : c.caller
            ? `Number given by the network: ${c.caller}. It does not prove who is calling.`
            : 'Number not kept.'}
      </p>
      {write && c.assignedTo === null && c.state !== 'ENDED' && <ClaimButton id={c.id} />}
      <h2 className="mt-6 mb-2 text-xl font-semibold">Draft, not confirmed</h2>
      {Object.keys(c.draft).length === 0 ? (
        <p>Nothing captured.</p>
      ) : (
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[12rem_1fr]">
          {Object.entries(c.draft).map(([k, v]) => (
            <div className="contents" key={k}>
              <dt className="font-medium">
                {k === 'placeIds' ? 'Businesses shown' : humanise(k.replace(/([A-Z])/g, '_$1'))}
              </dt>
              <dd className="break-words">{Array.isArray(v) ? `${v.length} from Google Maps` : String(v)}</dd>
            </div>
          ))}
        </dl>
      )}
      {questions.length > 0 && (
        <>
          <h2 className="mt-6 mb-2 text-xl font-semibold">Questions for businesses</h2>
          <ul>
            {questions.map((q) => (
              <li className="mb-1" key={q.id}>
                {q.shop}: {q.question} <span className="badge">{humanise(q.status)}</span>
                {q.answer ? ` ${q.answer}` : ''}
              </li>
            ))}
          </ul>
          <Link className="underline" href="/staff/shop-questions">
            Answer open questions
          </Link>
        </>
      )}
      {c.requestId ? (
        <Link className="mt-4 inline-block underline" href={`/staff/requests/${c.requestId}`}>
          Open the request
        </Link>
      ) : (
        write &&
        c.consent === 'given' &&
        c.assignedTo === ctx.actor.id && (
          <Link className="button mt-4" href={`/staff/requests/new?conversation=${c.id}`}>
            Create request from draft
          </Link>
        )
      )}
      <h2 className="mt-8 mb-2 text-xl font-semibold">Transcript</h2>
      {turns.length === 0 && <p>Nothing was kept.</p>}
      <ol>
        {turns.map((t, i) => (
          <li className="mb-2 break-words" key={i}>
            <strong>{t.role === 'agent' ? 'Assistant' : 'Customer'}:</strong> {t.text}
          </li>
        ))}
      </ol>
    </>
  );
}
