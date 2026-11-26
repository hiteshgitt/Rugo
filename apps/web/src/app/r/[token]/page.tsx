import type { RequestState } from '@rugo/core';
import type { Metadata } from 'next';
import { humanise } from '../../../components/form-parts';
import { container } from '../../../server/container';

export const metadata: Metadata = { title: 'Request status', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const TEXT: Record<RequestState, string> = {
  NEW: 'We have your request.',
  CLARIFYING: 'We need a few more details from you.',
  READY: 'Your request is ready. We need your approval before contacting providers.',
  EXECUTION_APPROVED: 'You approved us to contact providers. We have not started yet.',
  SOURCING: 'We are looking for providers.',
  OPTIONS_READY: 'Options are ready for you to review.',
  PURCHASE_APPROVED: 'You approved an option. The provider has not confirmed it yet.',
  FULFILLING: 'The provider confirmed your appointment.',
  COMPLETED: 'You told us this service was completed.',
  CANCELLED: 'This request was cancelled.',
  FAILED: 'We could not complete this request.',
};
const BEFORE_PURCHASE: RequestState[] = [
  'NEW',
  'CLARIFYING',
  'READY',
  'EXECUTION_APPROVED',
  'SOURCING',
  'OPTIONS_READY',
];
const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export default async function StatusPage({ params }: { params: Promise<{ token: string }> }) {
  const status = await container().requests.statusByToken((await params).token);
  if (!status) {
    return (
      <main className="mx-auto max-w-xl px-6 py-16">
        <h1 className="text-2xl font-semibold">This link is not available</h1>
        <p className="mt-2">It may have expired or been replaced. Ask Rugo for a new one.</p>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <p>
        {humanise(status.category)}, {status.city}
      </p>
      <h1 className="text-3xl font-semibold">{status.reference}</h1>
      <p className="my-6 text-xl">{TEXT[status.state]}</p>
      <p>
        Providers found: {status.found}. Providers spoken to: {status.spokenTo}.
      </p>
      {status.booking?.simulated && (
        <p className="mt-2 font-semibold">Simulated booking. No real provider is involved.</p>
      )}
      {status.booking?.state === 'CONFIRMED' && status.booking.start && status.booking.end && (
        <p className="mt-2">
          Appointment: {when.format(status.booking.start)} to {when.format(status.booking.end)}.
        </p>
      )}
      {status.booking?.state === 'CANCEL_REQUESTED' && (
        <p className="mt-2">We still need to tell the provider that this is cancelled.</p>
      )}
      {BEFORE_PURCHASE.includes(status.state) && !status.booking && (
        <p className="mt-2">No booking has been made and no payment has been taken.</p>
      )}
      <p className="mt-6 text-sm">
        Updated {when.format(status.updatedAt)}. Rugo never asks for your PIN, password or OTP.
      </p>
    </main>
  );
}
