import type { Metadata } from 'next';
import { VerifyContactForm } from '../../../components/verify-contact-form';
import { container } from '../../../server/container';

export const metadata: Metadata = { title: 'Confirm your number', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Opening the page changes nothing, so link previews cannot verify a number. */
export default async function VerifyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const live = /^[A-Za-z0-9_-]{43}$/.test(token) && (await container().messaging.verificationIsLive(token));
  return (
    <main className="mx-auto max-w-xl px-6 py-16">
      <h1 className="mb-4 text-2xl font-semibold">{live ? 'Confirm your number' : 'This link is not available'}</h1>
      {live ? <VerifyContactForm token={token} /> : <p>It may have expired or been used. Ask Rugo for a new one.</p>}
    </main>
  );
}
