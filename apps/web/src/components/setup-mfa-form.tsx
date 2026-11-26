'use client';

import { useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { z } from 'zod';
import { authPost } from './auth-client';
import { CodeField, Field, FormError } from './form-parts';

const enableResult = z.object({ totpURI: z.string(), backupCodes: z.array(z.string()) });
type Setup = { qr: string; secret: string; backupCodes: string[] };

export function SetupMfaForm() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    if (!setup) {
      const result = await authPost('/two-factor/enable', { password: form.get('password') }, enableResult);
      if (result.ok) {
        const { totpURI, backupCodes } = result.data;
        const secret = new URL(totpURI).searchParams.get('secret') ?? '';
        setSetup({ qr: await QRCode.toDataURL(totpURI, { width: 220, margin: 1 }), secret, backupCodes });
      } else setError(result.message);
    } else {
      const result = await authPost('/two-factor/verify-totp', { code: form.get('code') }, z.unknown());
      if (result.ok) return window.location.assign('/staff');
      setError(result.message);
    }
    setBusy(false);
  }

  return (
    <form key={setup ? 'verify' : 'password'} method="post" onSubmit={submit}>
      {setup ? (
        <>
          <p>1. Scan this code in your authenticator app.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- local data URL */}
          <img alt="QR code for your authenticator app" className="my-4" height={220} src={setup.qr} width={220} />
          <p>
            Or enter this key:{' '}
            <code className="break-all" data-testid="totp-secret">
              {setup.secret}
            </code>
          </p>
          <p className="mt-6">2. Store these backup codes somewhere safe. They are shown once.</p>
          <ul className="my-3 grid grid-cols-2 gap-1 font-mono text-sm">
            {setup.backupCodes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
          <p className="mb-4">3. Enter the code from your app.</p>
          <CodeField />
        </>
      ) : (
        <Field autoComplete="current-password" label="Confirm your password" name="password" type="password" />
      )}
      <FormError message={error} />
      <button className="button" disabled={busy} type="submit">
        {busy ? 'Checking…' : setup ? 'Finish setup' : 'Continue'}
      </button>
    </form>
  );
}
