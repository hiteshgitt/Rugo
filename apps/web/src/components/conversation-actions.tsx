'use client';

import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { FormError } from './form-parts';
import { useAction } from './use-action';

export function ClaimButton({ id }: { id: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  async function claim() {
    if ((await run('POST', `/conversations/${id}/claim`, {}, z.unknown())) !== null) router.refresh();
  }
  return (
    <>
      <FormError message={error} />
      <button className="button" disabled={busy} onClick={claim} type="button">
        Take over
      </button>
    </>
  );
}
