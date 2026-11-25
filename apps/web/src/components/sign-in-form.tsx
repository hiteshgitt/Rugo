'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { authPost } from './auth-client';
import { CodeField, Field, FormError } from './form-parts';

const signInResult = z.object({ twoFactorRedirect: z.boolean().optional() });

export function SignInForm() {
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    if (step === 'password') {
      const result = await authPost(
        '/sign-in/email',
        { email: form.get('email'), password: form.get('password') },
        signInResult,
      );
      if (!result.ok) setError(result.message);
      else if (result.data.twoFactorRedirect) setStep('code');
      else return window.location.assign('/staff');
    } else {
      const result = await authPost('/two-factor/verify-totp', { code: form.get('code') }, z.unknown());
      if (result.ok) return window.location.assign('/staff');
      setError(result.message);
    }
    setBusy(false);
  }

  return (
    <form key={step} method="post" onSubmit={submit}>
      {step === 'password' ? (
        <>
          <Field autoComplete="username" label="Email" name="email" type="email" />
          <Field autoComplete="current-password" label="Password" name="password" type="password" />
        </>
      ) : (
        <CodeField />
      )}
      <FormError message={error} />
      <button className="button" disabled={busy} type="submit">
        {busy ? 'Checking…' : step === 'password' ? 'Continue' : 'Sign in'}
      </button>
    </form>
  );
}
