'use client';

import { useState } from 'react';
import { z } from 'zod';
import { authPost } from './auth-client';
import { FormError } from './form-parts';

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setBusy(true);
    const result = await authPost('/sign-out', {}, z.unknown());
    if (result.ok) return window.location.assign('/staff/sign-in');
    setError(result.message);
    setBusy(false);
  }

  return (
    <>
      <FormError message={error} />
      <button className="button-quiet" disabled={busy} onClick={signOut} type="button">
        Sign out
      </button>
    </>
  );
}
