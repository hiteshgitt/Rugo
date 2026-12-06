'use client';

import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { FormError } from './form-parts';
import { useAction } from './use-action';

/** Tick or untick a readiness item only a person can check (admins). */
export function ReadinessCheck({ check, done }: { check: string; done: boolean }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <span>
      <FormError message={error} />
      <button
        className="underline"
        disabled={busy}
        onClick={async () => {
          if ((await run('PUT', '/readiness', { check, done: !done }, z.unknown())) !== null) router.refresh();
        }}
        type="button"
      >
        {done ? 'Take back' : 'Mark as done'}
      </button>
    </span>
  );
}
