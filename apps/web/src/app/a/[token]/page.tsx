import type { Metadata } from 'next';
import { ApprovalForm } from '../../../components/approval-form';
import { humanise } from '../../../components/form-parts';
import { container } from '../../../server/container';

export const metadata: Metadata = { title: 'Review options', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export default async function ApprovalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = /^[A-Za-z0-9_-]{43}$/.test(token) ? await container().fulfilment.optionsByToken(token) : null;
  if (!view) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16">
        <h1 className="text-2xl font-semibold">This link is not available</h1>
        <p className="mt-2">It may have expired or been replaced. Ask Rugo for a new one.</p>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-xl px-6 py-12">
      <p>{humanise(view.category)}</p>
      <h1 className="mb-4 text-3xl font-semibold">{view.reference}</h1>
      {view.approved ? (
        <p>You approved an option. It is booked only after the provider confirms.</p>
      ) : view.options.length === 0 ? (
        <p>There are no current options to approve. Prices may have expired. Ask Rugo for an update.</p>
      ) : (
        <ApprovalForm
          options={view.options.map((o) => ({
            quoteId: o.quoteId,
            quoteHash: o.quoteHash,
            title: `${o.businessName}${o.locality ? `, ${o.locality}` : ''}`,
            simulated: o.simulated,
            total: `₹${(o.totalPaise / 100).toFixed(2)}`,
            facts: [
              ['Tax', o.taxIncluded ? 'Included' : 'Not included, so you may pay more'],
              ['Includes', o.includes],
              ['Availability', o.availability],
              ['Warranty', o.warranty],
              ['Cancellation', o.cancellationTerms],
              [
                'Payment',
                o.paymentTiming === 'after_service'
                  ? 'To the provider, after the service'
                  : 'To the provider, before the service',
              ],
              ['Checks', o.trust === 'discovered' ? 'Not verified by Rugo' : humanise(o.trust)],
              ['Source', o.sourceName],
              ['Price given', when.format(o.confirmedAt)],
              ['Price valid until', when.format(o.expiresAt)],
            ],
          }))}
          token={token}
        />
      )}
    </main>
  );
}
