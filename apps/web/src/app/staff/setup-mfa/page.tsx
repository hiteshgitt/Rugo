import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SetupMfaForm } from '../../../components/setup-mfa-form';
import { SignOutButton } from '../../../components/sign-out-button';
import { readSession } from '../../../server/session';

export default async function SetupMfaPage() {
  const session = await readSession(await headers());
  if (!session) redirect('/staff/sign-in');
  if (session.mfaEnabled) redirect('/staff');
  return (
    <>
      <h1 className="text-2xl font-semibold">Set up two-factor authentication</h1>
      <p className="mt-2 mb-6">Staff access requires an authenticator app.</p>
      <SetupMfaForm />
      <div className="mt-8">
        <SignOutButton />
      </div>
    </>
  );
}
