'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Field, FormError } from './form-parts';
import { useAction } from './use-action';

interface Option {
  quoteId: string;
  quoteHash: string;
  title: string;
  simulated: boolean;
  total: string;
  facts: string[][];
}

export function ApprovalForm({ token, options }: { token: string; options: Option[] }) {
  const { run, busy, error } = useAction();
  const [choice, setChoice] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const selected = options.find((o) => o.quoteId === choice);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const phoneLast4 = new FormData(event.currentTarget).get('phoneLast4');
    const result = await run(
      'POST',
      '/customer/purchase-approval',
      { token, quoteId: selected.quoteId, quoteHash: selected.quoteHash, phoneLast4, confirmed: true },
      z.unknown(),
    );
    if (result !== null) setDone(true);
  }

  if (done) return <p role="status">Approved. It is booked only after the provider confirms. Rugo will tell you.</p>;
  return (
    <form onSubmit={submit}>
      <fieldset>
        <legend className="mb-3 text-lg font-semibold">Choose an option</legend>
        {options.map((o) => (
          <label className="panel block cursor-pointer" key={o.quoteId}>
            <span className="flex gap-3 font-semibold">
              <input
                checked={choice === o.quoteId}
                name="option"
                onChange={() => setChoice(o.quoteId)}
                required
                type="radio"
              />
              {o.title}: {o.total}
            </span>
            {o.simulated && <span className="badge mt-2">Simulated, not a real business</span>}
            <dl className="mt-3 grid grid-cols-[8rem_1fr] gap-1">
              {o.facts.map(([k, v]) => (
                <div className="contents" key={k}>
                  <dt>{k}</dt>
                  <dd className="break-words">{v}</dd>
                </div>
              ))}
            </dl>
          </label>
        ))}
      </fieldset>
      <Field
        autoComplete="off"
        inputMode="numeric"
        label="Last 4 digits of your mobile number"
        maxLength={4}
        name="phoneLast4"
        pattern="[0-9]{4}"
      />
      <label className="mb-4 flex gap-3" key={choice}>
        <input required type="checkbox" />
        {selected ? `I approve ${selected.title} for ${selected.total} on these terms` : 'Choose an option first'}
      </label>
      <p className="mb-4">No payment is taken here. Rugo never asks for your PIN, password or OTP.</p>
      <FormError message={error} />
      <button className="button" disabled={busy || !selected} type="submit">
        {busy ? 'Saving…' : 'Approve'}
      </button>
    </form>
  );
}
