'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Field, FormError, humanise, optionsOf, Select } from './form-parts';
import { useAction } from './use-action';

const EVIDENCE = '[A-Za-z][A-Za-z0-9:_\\-]*';

export function ControlForm({ control }: { control: { key: string; enabled: boolean; dailyLimit: number | null } }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      enabled: form.get('enabled') === 'on',
      dailyLimit: control.key === 'intake' ? Number(form.get('dailyLimit')) : null,
      reasonRef: form.get('reasonRef'),
    };
    if ((await run('PUT', `/controls/${control.key}`, body, z.unknown())) !== null) router.refresh();
  }
  return (
    <form className="mt-3" onSubmit={submit}>
      <Select
        defaultValue={control.enabled ? 'on' : 'off'}
        label={`${humanise(control.key)} switch`}
        name="enabled"
        options={optionsOf(['on', 'off'])}
      />
      {control.key === 'intake' && (
        <Field
          defaultValue={control.dailyLimit ?? 10}
          label="New requests a day"
          min="0"
          name="dailyLimit"
          type="number"
        />
      )}
      <Field label="Reason reference" name="reasonRef" pattern={EVIDENCE} />
      <FormError message={error} />
      <button className="button-quiet" disabled={busy} type="submit">
        Save {humanise(control.key).toLowerCase()}
      </button>
    </form>
  );
}

export function CostForm({ requestId }: { requestId: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const body = {
      kind: form.get('kind'),
      amountPaise: Math.round(Number(form.get('amount')) * 100),
      minutes: Number(form.get('minutes')),
      evidenceRef: form.get('evidenceRef'),
    };
    if ((await run('POST', `/service-requests/${requestId}/costs`, body, z.unknown())) !== null) {
      element.reset();
      router.refresh();
    }
  }
  return (
    <details className="panel">
      <summary className="cursor-pointer">Record time or cost</summary>
      <form className="mt-3" onSubmit={submit}>
        <p className="mb-3">Entries cannot be edited or deleted.</p>
        <Select
          label="Cost type"
          name="kind"
          options={optionsOf(['human_time', 'telephony', 'ai', 'messaging', 'travel', 'refund', 'other'])}
        />
        <Field defaultValue="0" label="Amount (₹)" min="0" name="amount" step="0.01" type="number" />
        <Field defaultValue="0" label="Minutes" min="0" name="minutes" type="number" />
        <Field label="Cost reference" name="evidenceRef" pattern={EVIDENCE} />
        <FormError message={error} />
        <button className="button-quiet" disabled={busy} type="submit">
          Save cost
        </button>
      </form>
    </details>
  );
}

export function OpenPrivacyForm({ customerId }: { customerId: string }) {
  const { run, busy, error } = useAction();
  const [done, setDone] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if ((await run('POST', `/customers/${customerId}/privacy-requests`, body, z.unknown())) !== null) setDone(true);
  }
  if (done)
    return (
      <p className="panel" role="status">
        Privacy request opened. A supervisor will handle it.
      </p>
    );
  return (
    <details className="panel">
      <summary className="cursor-pointer">Customer asked about their data</summary>
      <form className="mt-3" onSubmit={submit}>
        <Select
          label="They want"
          name="kind"
          options={[
            { value: 'access', label: 'A copy' },
            { value: 'correction', label: 'A correction' },
            { value: 'erasure', label: 'Deletion' },
          ]}
        />
        <Field label="Identity check reference" name="identityEvidenceRef" pattern={EVIDENCE} />
        <FormError message={error} />
        <button className="button-quiet" disabled={busy} type="submit">
          Open privacy request
        </button>
      </form>
    </details>
  );
}

export function PrivacyActions({ id, kind }: { id: string; kind: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const base = `/privacy-requests/${id}`;
  async function post(path: string, body: unknown) {
    if ((await run('POST', `${base}${path}`, body, z.unknown())) !== null) router.refresh();
  }
  async function download() {
    const data = await run('POST', `${base}/export`, {}, z.unknown());
    if (data === null) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `rugo-export-${id.slice(0, 8)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  const submit = (path: string, build: (f: FormData) => unknown) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await post(path, build(new FormData(event.currentTarget)));
  };
  const orNull = (v: FormDataEntryValue | null) => String(v ?? '').trim() || null;
  return (
    <>
      <FormError message={error} />
      {kind === 'access' && (
        <div className="flex flex-wrap gap-3">
          <button className="button-quiet" disabled={busy} onClick={download} type="button">
            Download copy
          </button>
          <button className="button-quiet" disabled={busy} onClick={() => post('/complete', {})} type="button">
            Customer received it
          </button>
        </div>
      )}
      {kind === 'correction' && (
        <form
          onSubmit={submit('/correct', (f) => ({
            displayName: orNull(f.get('displayName')),
            preferredLanguage: f.get('preferredLanguage'),
            city: orNull(f.get('city')),
            pinCode: orNull(f.get('pinCode')),
          }))}
        >
          <p className="mb-3">These values replace the saved profile. Blank removes a value.</p>
          <Field label="Name" maxLength={120} name="displayName" required={false} />
          <Select
            label="Language"
            name="preferredLanguage"
            options={[
              { value: 'mr', label: 'Marathi' },
              { value: 'hi', label: 'Hindi' },
              { value: 'en', label: 'English' },
            ]}
          />
          <Field label="City" name="city" required={false} />
          <Field label="PIN code" name="pinCode" pattern="[1-9][0-9]{5}" required={false} />
          <button className="button-quiet" disabled={busy} type="submit">
            Save correction
          </button>
        </form>
      )}
      {kind === 'erasure' && (
        <form onSubmit={submit('/erase', () => ({}))}>
          <label className="mb-3 flex gap-3">
            <input required type="checkbox" /> Delete this customer’s personal data permanently
          </label>
          <button className="button-quiet" disabled={busy} type="submit">
            Delete data
          </button>
        </form>
      )}
      <form className="mt-4" onSubmit={submit('/reject', (f) => ({ reason: f.get('reason') }))}>
        <Select
          label="Or reject because"
          name="reason"
          options={optionsOf(['identity_not_verified', 'active_request', 'withdrawn', 'duplicate'])}
        />
        <button className="button-quiet" disabled={busy} type="submit">
          Reject
        </button>
      </form>
    </>
  );
}
