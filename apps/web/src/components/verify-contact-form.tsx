'use client';

import { useState } from 'react';
import { z } from 'zod';
import { FormError } from './form-parts';
import { useAction } from './use-action';

export function VerifyContactForm({ token }: { token: string }) {
  const { run, busy, error } = useAction();
  const [verified, setVerified] = useState<boolean | null>(null);
  async function confirm() {
    const result = await run('POST', '/customer/contact-verification', { token }, z.object({ verified: z.boolean() }));
    if (result) setVerified(result.verified);
  }
  if (verified === true) return <p role="status">Your number is confirmed.</p>;
  if (verified === false)
    return <p role="status">We could not confirm this number. A person at Rugo will need to help.</p>;
  return (
    <>
      <p className="mb-4">Only continue if you asked Rugo for help. Rugo never asks for your PIN, password or OTP.</p>
      <FormError message={error} />
      <button className="button" disabled={busy} onClick={confirm} type="button">
        {busy ? 'Confirming…' : 'Yes, this is my number'}
      </button>
    </>
  );
}
