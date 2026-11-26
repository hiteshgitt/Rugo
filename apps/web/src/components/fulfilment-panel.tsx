'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Field, FormError, optionsOf, Select } from './form-parts';
import { useAction } from './use-action';

type Choice = { value: string; label: string };
interface Props {
  id: string;
  version: number;
  state: string;
  bookingState: string | null;
  /** Recorded contacts that reached a provider. */
  contacts: (Choice & { businessId: string })[];
  /** Contacts with the booked provider, by what each action accepts. */
  bookingContacts: Choice[];
  cancelContacts: Choice[];
  quotes: { id: string; hash: string; label: string }[];
  approvedTotal: string | null;
  openCases: Choice[];
  canResolve: boolean;
}

const ist = (value: FormDataEntryValue | null) => new Date(`${String(value)}:00+05:30`).toISOString();
const paise = (value: FormDataEntryValue | null) => Math.round(Number(value) * 100);
const pick = (choices: Choice[]) => [
  { value: '', label: 'Choose a recorded contact' },
  ...choices.map(({ value, label }) => ({ value, label })),
];
const EVIDENCE = '[A-Za-z][A-Za-z0-9:_\\-]*';
const ROLES = optionsOf(['owner', 'technician', 'staff']);

export function FulfilmentPanel(p: Props) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [link, setLink] = useState<string | null>(null);
  const base = `/service-requests/${p.id}`;
  const { version } = p;

  const send = (path: string, build: (form: FormData) => unknown) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if ((await run('POST', path, build(new FormData(form)), z.unknown())) !== null) {
      form.reset();
      router.refresh();
    }
  };
  async function post(path: string, body: unknown) {
    if ((await run('POST', `${base}${path}`, body, z.unknown())) !== null) router.refresh();
  }
  async function createLink() {
    const result = await run('POST', `${base}/approval-links`, {}, z.object({ url: z.string() }));
    if (result) setLink(result.url);
  }
  const submit = (label: string, quiet = false) => (
    <button className={quiet ? 'button-quiet' : 'button'} disabled={busy} type="submit">
      {label}
    </button>
  );
  const windowFields = (
    <>
      <Field label="Appointment start (IST)" name="start" type="datetime-local" />
      <Field label="Appointment end (IST)" name="end" type="datetime-local" />
    </>
  );
  const appointment = (f: FormData) => ({ appointmentStart: ist(f.get('start')), appointmentEnd: ist(f.get('end')) });
  const quoting = p.state === 'SOURCING' || p.state === 'OPTIONS_READY';

  return (
    <>
      <FormError message={error} />
      {quoting && p.contacts.length > 0 && (
        <form
          className="panel"
          onSubmit={send(`${base}/quotes`, (f) => ({
            version,
            attemptId: f.get('attemptId'),
            businessId: p.contacts.find((c) => c.value === f.get('attemptId'))?.businessId,
            totalPaise: paise(f.get('total')),
            taxIncluded: f.get('taxIncluded') === 'yes',
            includes: f.get('includes'),
            availability: f.get('availability'),
            warranty: f.get('warranty'),
            cancellationTerms: f.get('cancellationTerms'),
            paymentTiming: f.get('paymentTiming'),
            confirmerRole: f.get('confirmerRole'),
            expiresAt: ist(f.get('expiresAt')),
          }))}
        >
          <h3 className="mb-2 font-semibold">Record a quote</h3>
          <p className="mb-3">
            Record only what the provider told you. A new quote replaces that provider’s earlier one.
          </p>
          <Select defaultValue="" label="Contact this quote came from" name="attemptId" options={pick(p.contacts)} />
          <Field label="Total price (₹)" min="1" name="total" step="0.01" type="number" />
          <Select label="Tax included" name="taxIncluded" options={optionsOf(['yes', 'no'])} />
          <Field label="What it includes" name="includes" />
          <Field label="Availability" name="availability" />
          <Field label="Warranty" name="warranty" />
          <Field label="Cancellation terms" name="cancellationTerms" />
          <Select label="Payment" name="paymentTiming" options={optionsOf(['after_service', 'before_service'])} />
          <Select label="Confirmed by" name="confirmerRole" options={ROLES} />
          <Field label="Quote valid until (IST)" name="expiresAt" type="datetime-local" />
          {submit('Save quote')}
        </form>
      )}
      {quoting && p.quotes.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-3">
          {p.state === 'SOURCING' && (
            <button
              className="button"
              disabled={busy}
              onClick={() => post('/transitions', { version, to: 'OPTIONS_READY' })}
              type="button"
            >
              Options ready
            </button>
          )}
          {p.state === 'OPTIONS_READY' && (
            <button className="button" disabled={busy} onClick={createLink} type="button">
              Create approval link
            </button>
          )}
          {p.quotes.map((q) => (
            <button
              className="button-quiet"
              disabled={busy}
              key={q.id}
              onClick={() => post('/quotes/withdraw', { version, quoteId: q.id })}
              type="button"
            >
              Withdraw {q.label}
            </button>
          ))}
        </div>
      )}
      {link && (
        <p className="mb-6 break-all" role="status">
          Shown once, for this customer only:{' '}
          <a className="underline" data-testid="approval-link" href={link}>
            {link}
          </a>
        </p>
      )}
      {p.state === 'OPTIONS_READY' && p.quotes.length > 0 && (
        <form
          className="panel"
          onSubmit={send(`${base}/purchase-approval`, (f) => {
            const quote = p.quotes.find((q) => q.id === f.get('quoteId'));
            return {
              version,
              quoteId: quote?.id,
              quoteHash: quote?.hash,
              channel: 'phone',
              evidenceRef: f.get('evidenceRef'),
            };
          })}
        >
          <h3 className="mb-2 font-semibold">Record approval given by phone</h3>
          <p className="mb-3">Read out the provider, total, tax, terms and expiry first.</p>
          <Select
            defaultValue=""
            label="Approved option"
            name="quoteId"
            options={[
              { value: '', label: 'Choose an option' },
              ...p.quotes.map((q) => ({ value: q.id, label: q.label })),
            ]}
          />
          <Field label="Purchase approval evidence reference" name="evidenceRef" pattern={EVIDENCE} />
          {submit('Customer approved this option')}
        </form>
      )}
      {p.bookingState === 'PENDING' && (
        <form
          className="panel"
          onSubmit={send(`${base}/booking`, (f) => ({
            action: 'confirm',
            version,
            attemptId: f.get('attemptId'),
            confirmedTotalPaise: paise(f.get('total')),
            confirmerRole: f.get('confirmerRole'),
            customerDetailsShared: f.get('shared') === 'on',
            ...appointment(f),
          }))}
        >
          <h3 className="mb-2 font-semibold">Provider confirmed</h3>
          <p className="mb-3">
            Approved total: {p.approvedTotal}. Record a new contact after the approval, then confirm here.
          </p>
          <Select
            defaultValue=""
            label="Contact that confirmed it"
            name="attemptId"
            options={pick(p.bookingContacts)}
          />
          <Field label="Total the provider confirmed (₹)" min="1" name="total" step="0.01" type="number" />
          <Select label="Confirmed by" name="confirmerRole" options={ROLES} />
          {windowFields}
          <label className="mb-4 flex gap-3">
            <input name="shared" type="checkbox" /> I shared the customer’s details (needs their consent)
          </label>
          {submit('Confirm booking')}
        </form>
      )}
      {p.bookingState === 'CONFIRMED' && (
        <>
          <form
            className="panel"
            onSubmit={send(`${base}/closeout`, (f) => ({
              version,
              outcome: f.get('outcome'),
              customerEvidenceRef: f.get('evidenceRef'),
              rating: f.get('rating') ? Number(f.get('rating')) : null,
              comment: String(f.get('comment') ?? '').trim() || null,
            }))}
          >
            <h3 className="mb-2 font-semibold">Close with the customer’s confirmation</h3>
            <Select
              defaultValue=""
              label="Outcome"
              name="outcome"
              options={[{ value: '', label: 'Choose an outcome' }, ...optionsOf(['completed', 'not_delivered'])]}
            />
            <Field label="Customer confirmation reference" name="evidenceRef" pattern={EVIDENCE} />
            <Select
              label="Rating"
              name="rating"
              options={[{ value: '', label: 'Not given' }, ...optionsOf(['1', '2', '3', '4', '5'])]}
              required={false}
            />
            <Field label="Comment (optional)" maxLength={1000} name="comment" required={false} />
            {submit('Close request')}
          </form>
          <form
            className="panel"
            onSubmit={send(`${base}/booking`, (f) => ({
              action: 'reschedule',
              version,
              attemptId: f.get('attemptId'),
              customerAgreedRef: f.get('agreed'),
              ...appointment(f),
            }))}
          >
            <h3 className="mb-2 font-semibold">Reschedule</h3>
            <Select
              defaultValue=""
              label="Contact that agreed the new time"
              name="attemptId"
              options={pick(p.bookingContacts)}
            />
            <Field label="Customer agreement reference" name="agreed" pattern={EVIDENCE} />
            {windowFields}
            {submit('Save new time', true)}
          </form>
        </>
      )}
      {(p.bookingState === 'PENDING' || p.bookingState === 'CONFIRMED') && (
        <form
          className="panel"
          onSubmit={send(`${base}/booking`, (f) => ({ action: 'decline', version, attemptId: f.get('attemptId') }))}
        >
          <h3 className="mb-2 font-semibold">Provider declined or cancelled</h3>
          <Select
            defaultValue=""
            label="Contact where they declined"
            name="attemptId"
            options={pick(p.bookingContacts)}
          />
          {submit('Record decline', true)}
        </form>
      )}
      {p.bookingState === 'CANCEL_REQUESTED' && (
        <form
          className="panel"
          onSubmit={send(`${base}/booking`, (f) => ({
            action: 'provider_informed',
            version,
            attemptId: f.get('attemptId'),
          }))}
        >
          <h3 className="mb-2 font-semibold">The provider still expects this visit</h3>
          <p className="mb-3">Tell them it is cancelled, record the contact below, then confirm here.</p>
          <Select
            defaultValue=""
            label="Contact where you told them"
            name="attemptId"
            options={pick(p.cancelContacts)}
          />
          {submit('Provider was told')}
        </form>
      )}
      {p.canResolve &&
        p.openCases.map((c) => (
          <form
            className="panel"
            key={c.value}
            onSubmit={send(`/cases/${c.value}/resolution`, (f) => ({ resolution: f.get('resolution') }))}
          >
            <Field label={`Resolution for: ${c.label}`} maxLength={2000} name="resolution" />
            {submit('Resolve case', true)}
          </form>
        ))}
      <details className="panel">
        <summary className="cursor-pointer">Open a support case</summary>
        <form
          className="mt-3"
          onSubmit={send(`${base}/cases`, (f) => ({ category: f.get('category'), description: f.get('description') }))}
        >
          <p className="mb-3">An open case pauses approval, booking and completion.</p>
          <Select
            label="Category"
            name="category"
            options={optionsOf(['quality', 'price_dispute', 'no_show', 'safety', 'privacy', 'other'])}
          />
          <Field label="Case description" maxLength={2000} name="description" />
          {submit('Open case', true)}
        </form>
      </details>
    </>
  );
}
