import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignInForm } from '../../../components/sign-in-form';
import { readSession } from '../../../server/session';

export default async function SignInPage() {
  if (await readSession(await headers())) redirect('/staff');
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Staff sign in</h1>
      <div className="max-w-md">
        <SignInForm />
      </div>
    </>
  );
}
