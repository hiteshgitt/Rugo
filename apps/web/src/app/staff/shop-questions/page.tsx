import { can } from '@rugo/core';
import Link from 'next/link';
import { humanise } from '../../../components/form-parts';
import { BusinessCallTest } from '../../../components/business-call-test';
import { InviteShop } from '../../../components/invite-shop';
import { ShopAnswerForm } from '../../../components/shop-answer-form';
import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

/**
 * Questions callers asked Rugo to put to a business. Staff call the business (number from Google, looked up now,
 * never stored) and write what it said; the answer appears in the caller's app.
 */
export default async function ShopQuestionsPage() {
  const { session, ctx } = await requireStaffPage();
  const { conversations, placeDetails, voiceGateway, prices } = container();
  const questions = await conversations.shopQuestions(ctx);
  // Businesses that joined: their questions wait on their own page.
  const joined = new Set((await prices.shopLinks(ctx)).flatMap((l) => (l.placeId && !l.revokedAt ? [l.placeId] : [])));
  const open = questions.filter((q) => q.status === 'open');
  const done = questions.filter((q) => q.status !== 'open').slice(0, 20);
  const contacts = new Map(
    await Promise.all(
      [...new Set(open.map((q) => q.placeId))].map(
        async (id) => [id, placeDetails ? await placeDetails.contact(id).catch(() => null) : null] as const,
      ),
    ),
  );
  const write = can(ctx.actor, 'request:write');
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="text-2xl font-semibold">Shop questions</h1>
      <p className="my-4">
        Call the business, say you are calling from Rugo for a customer, ask the question, and write what they said.
        Never share the customer&apos;s name or number.
      </p>
      {open.length === 0 && <p>No open questions.</p>}
      <ul>
        {open.map((q) => {
          const contact = contacts.get(q.placeId);
          return (
            <li className="mb-6 border-b border-ink/20 pb-4" key={q.id}>
              <p className="font-semibold">{contact?.name ?? q.shop}</p>
              <p>
                {contact?.phone ? (
                  <a className="underline" href={`tel:${contact.phone.replace(/\s/g, '')}`}>
                    {contact.phone}
                  </a>
                ) : (
                  'No phone number on Google'
                )}
                {contact?.address ? ` · ${contact.address}` : ''}
                {contact?.mapsUrl ? (
                  <>
                    {' · '}
                    <a className="underline" href={contact.mapsUrl} rel="noreferrer" target="_blank">
                      Google Maps
                    </a>
                  </>
                ) : null}
              </p>
              <p className="mt-1">Question: {q.question}</p>
              <p className="text-sm">
                Asked {q.createdAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} ·{' '}
                <Link className="underline" href={`/staff/conversations/${q.conversationId}`}>
                  Call
                </Link>
              </p>
              {joined.has(q.placeId) ? (
                <p className="mt-1 text-sm">
                  This business answers in Rugo: the question is on its page
                  {q.shopNotifiedAt ? ' and it was told on Telegram' : ''}. Call only if it is slow.
                </p>
              ) : write ? (
                <InviteShop
                  placeId={q.placeId}
                  shop={contact?.name ?? q.shop}
                  pinCode={/\b[1-9]\d{5}\b/.exec(contact?.address ?? '')?.[0] ?? null}
                />
              ) : null}
              {write && <ShopAnswerForm key={q.aiAnswer?.at ?? 'none'} id={q.id} ai={q.aiAnswer} />}
              {write && voiceGateway ? <BusinessCallTest id={q.id} /> : null}
            </li>
          );
        })}
      </ul>
      {done.length > 0 && (
        <>
          <h2 className="mt-8 mb-2 text-xl font-semibold">Recently answered</h2>
          <ul>
            {done.map((q) => (
              <li className="mb-1" key={q.id}>
                {q.shop}: {q.question} <span className="badge">{humanise(q.status)}</span> {q.answer ?? ''}
                {q.rating === 'wrong' ? (
                  <span className="ml-2 font-semibold text-[#B3261E]">
                    Customer says wrong or out of date: check with the business (its price is hidden)
                  </span>
                ) : q.rating === 'helpful' ? (
                  <span className="ml-2 text-[#2F7D62]">Customer found it helpful</span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
