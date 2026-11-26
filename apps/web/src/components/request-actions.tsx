'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Field, FormError, humanise, optionsOf, Select } from './form-parts';
import { useAction } from './use-action';

type Props = { id: string; version: number; state: string; next: string[]; feePaise: number; closeReasons: string[] };
const LABELS: Record<string, string> = {
  CLARIFYING: 'Needs clarification',
  READY: 'Mark ready',
  SOURCING: 'Start finding providers',
};

export function RequestActions({ id, version, state, next, feePaise, closeReasons }: Props) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [link, setLink] = useState<string | null>(null);
  const base = `/service-requests/${id}`;

  async function post(path: string, body: unknown) {
    const result = await run('POST', `${base}${path}`, body, z.unknown());
    if (result !== null) router.refresh();
  }
  async function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post('/execution-approval', { version, feePaise, channel: 'phone', evidenceRef: form.get('evidenceRef') });
  }
  async function close(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await post('/transitions', { version, to: form.get('to'), reason: form.get('reason') });
  }
  async function note(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const result = await run('POST', `${base}/notes`, { body: new FormData(form).get('body') }, z.unknown());
    if (result !== null) {
      form.reset();
      router.refresh();
    }
  }
  async function createLink() {
    const result = await run('POST', `${base}/status-links`, {}, z.object({ url: z.string() }));
    if (result) setLink(result.url);
  }

  const direct = next.filter((s) => s in LABELS);
  return (
    <>
      <FormError message={error} />
      <div className="mb-6 flex flex-wrap gap-3">
        {direct.map((to) => (
          <button
            className={to === 'CLARIFYING' ? 'button-quiet' : 'button'}
            disabled={busy}
            key={to}
            onClick={() => post('/transitions', { version, to })}
            type="button"
          >
            {LABELS[to]}
          </button>
        ))}
        {state === 'SOURCING' && (
          <button className="button" disabled={busy} onClick={() => post('/discovery', {})} type="button">
            Find providers
          </button>
        )}
        <button className="button-quiet" disabled={busy} onClick={() => post('/assignment', { version })} type="button">
          Assign to me
        </button>
        <button className="button-quiet" disabled={busy} onClick={createLink} type="button">
          Create customer status link
        </button>
      </div>
      {link && (
        <p className="mb-6 break-all" role="status">
          Shown once; replaces any earlier link:{' '}
          <a className="underline" href={link}>
            {link}
          </a>
        </p>
      )}
      {next.includes('EXECUTION_APPROVED') && (
        <form className="panel" onSubmit={approve}>
          <h2 className="mb-2 font-semibold">Record customer approval</h2>
          <p className="mb-3">
            Read the request back. Fee: ₹{(feePaise / 100).toFixed(2)}. This lets Rugo contact providers. It does not
            approve a purchase or booking.
          </p>
          <Field label="Approval evidence reference" name="evidenceRef" pattern="[A-Za-z][A-Za-z0-9:_\-]*" />
          <button className="button" disabled={busy} type="submit">
            Customer approved
          </button>
        </form>
      )}
      <form className="panel" onSubmit={note}>
        <Field label="Add note" maxLength={2000} name="body" />
        <button className="button-quiet" disabled={busy} type="submit">
          Save note
        </button>
      </form>
      {next.includes('CANCELLED') && (
        <form className="panel" onSubmit={close}>
          <Select label="Close as" name="to" options={optionsOf(['CANCELLED', 'FAILED'])} />
          <Select
            label="Reason"
            name="reason"
            options={closeReasons.map((value) => ({ value, label: humanise(value) }))}
          />
          <button className="button-quiet" disabled={busy} type="submit">
            Close request
          </button>
        </form>
      )}
    </>
  );
}

export function AttemptForm({
  requestId,
  businessId,
  simulated,
  purpose,
}: {
  requestId: string;
  businessId: string;
  simulated: boolean;
  purpose: 'enquiry' | 'cancel_booking';
}) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const outcome = new FormData(event.currentTarget).get('outcome');
    const result = await run(
      'POST',
      `/service-requests/${requestId}/contact-attempts`,
      { businessId, outcome, purpose },
      z.unknown(),
    );
    if (result !== null) router.refresh();
  }
  return (
    <form onSubmit={submit}>
      <Select
        label="Contact result"
        name="outcome"
        options={[
          { value: '', label: 'Choose a result' },
          ...optionsOf(['reached', 'no_answer', 'busy', 'wrong_number', 'refused', 'opted_out']),
        ]}
      />
      <FormError message={error} />
      <button className="button-quiet" disabled={busy} type="submit">
        {simulated
          ? 'Record simulated attempt'
          : purpose === 'cancel_booking'
            ? 'Record cancellation contact'
            : 'Record attempt'}
      </button>
    </form>
  );
}
