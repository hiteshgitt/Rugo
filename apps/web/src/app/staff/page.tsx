import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignOutButton } from '../../components/sign-out-button';
import { readSession } from '../../server/session';

export default async function StaffPage() {
  const session = await readSession(await headers());
  if (!session) redirect('/staff/sign-in');
  if (!session.mfaEnabled) redirect('/staff/setup-mfa');
  return (
    <>
      <h1 className="text-2xl font-semibold">Operator console</h1>
      <p className="mt-2">
        Signed in as {session.name} ({session.actor.role}).
      </p>
      <p className="my-6">There are no requests to show. The request queue arrives in Phase 2.</p>
      <SignOutButton />
    </>
  );
}
