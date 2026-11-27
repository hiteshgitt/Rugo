'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Field, FormError, optionsOf, Select } from './form-parts';
import { useAction } from './use-action';

const created = z.object({ id: z.string() });

interface Source {
  id: string;
  caller: string;
  draft: Partial<
    Record<
      'applianceType' | 'issue' | 'description' | 'locality' | 'pinCode' | 'preferredTime' | 'customerName',
      string | undefined
    >
  >;
  /** An app call: the signed-in customer who made it. Their account is used; no lookup, no new customer. */
  appCustomer?: {
    id: string;
    displayName: string | null;
    verifiedPhone: string | null;
    providerContact: boolean;
  } | null;
}

export function NewRequestForm({
  capabilities,
  conversation,
}: {
  capabilities: { key: string; label: string }[];
  conversation: Source | null;
}) {
  const draft = conversation?.draft ?? {};
  const router = useRouter();
  const { run, busy, error } = useAction();
  const app = conversation?.appCustomer ?? null;
  const [matches, setMatches] = useState<string[] | null>(app ? [] : null);
  const [customerId, setCustomerId] = useState(app?.id ?? '');
  const [phone, setPhone] = useState(conversation?.caller ?? '');
  // Survives a failed second step, so retrying does not create another customer.
  const [createdFor, setCreatedFor] = useState<{ signature: string; id: string } | null>(null);

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await run('POST', '/customers/lookup', { phone }, z.object({ ids: z.array(z.string()) }));
    if (result) {
      setMatches(result.ids);
      setCustomerId('');
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    let id = customerId;
    if (!id) {
      const evidence = { channel: 'phone', noticeVersion: text('noticeVersion'), evidenceRef: text('evidenceRef') };
      const consents = [
        'service_delivery',
        ...(form.get('providerContact') ? ['provider_contact'] : []),
        ...(form.get('messaging') ? ['messaging'] : []),
      ].map((purpose) => ({
        purpose,
        status: 'granted',
        ...evidence,
      }));
      const body = {
        displayName: text('displayName') || null,
        preferredLanguage: text('preferredLanguage'),
        contact: { channel: 'phone', value: phone },
        consents,
      };
      const signature = JSON.stringify(body);
      if (createdFor?.signature === signature) id = createdFor.id;
      else {
        const customer = await run('POST', '/customers', body, created);
        if (!customer) return;
        setCreatedFor({ signature, id: customer.id });
        id = customer.id;
      }
    }
    const request = await run(
      'POST',
      '/service-requests',
      {
        customerId: id,
        capabilityKey: text('capabilityKey'),
        channel: 'phone',
        requirements: {
          applianceType: text('applianceType'),
          issue: text('issue'),
          description: text('description'),
          locality: text('locality'),
          pinCode: text('pinCode'),
          preferredTime: text('preferredTime'),
        },
      },
      created,
    );
    if (!request) return;
    if (conversation) {
      const linked = await run(
        'POST',
        `/conversations/${conversation.id}/link`,
        { requestId: request.id },
        z.unknown(),
      );
      if (linked === null) return;
    }
    router.push(`/staff/requests/${request.id}`);
  }

  if (!matches) {
    return (
      <form onSubmit={lookup}>
        <Field
          autoComplete="off"
          inputMode="tel"
          label="Customer mobile number"
          onChange={(e) => setPhone(e.target.value)}
          value={phone}
        />
        <FormError message={error} />
        <button className="button" disabled={busy} type="submit">
          {busy ? 'Checking…' : 'Continue'}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={submit}>
      {conversation && (
        <p className="mb-4">Details come from an unconfirmed draft. Read each one back to the customer.</p>
      )}
      {app && (
        <p className="mb-4 rounded border border-ink/30 p-3">
          App customer: <strong>{app.displayName ?? 'name not given yet'}</strong>, verified number{' '}
          {app.verifiedPhone ?? 'unknown'}. The request goes to their account and appears in their app.
          {app.providerContact
            ? ' They have allowed Rugo to contact providers.'
            : ' They have not yet allowed Rugo to contact providers: ask them to allow it in the app (My details) before approving.'}
        </p>
      )}
      {!app && matches.length > 0 && (
        <>
          <p className="mb-2">
            This number matches a saved customer. Confirm who is calling: a matching number is not proof.
          </p>
          <Select
            label="Customer"
            onChange={(e) => setCustomerId(e.target.value)}
            options={[
              { value: '', label: 'New customer' },
              ...matches.map((id) => ({ value: id, label: `Saved customer ${id.slice(0, 8)}` })),
            ]}
            required={false}
            value={customerId}
          />
        </>
      )}
      {!customerId && (
        <fieldset className="mb-6">
          <legend className="mb-3 text-lg font-semibold">Customer</legend>
          <Field
            label="Name (optional)"
            maxLength={120}
            name="displayName"
            required={false}
            defaultValue={draft.customerName}
          />
          <Select
            label="Language"
            name="preferredLanguage"
            options={[
              { value: 'mr', label: 'Marathi' },
              { value: 'hi', label: 'Hindi' },
              { value: 'en', label: 'English' },
            ]}
          />
          <Field label="Consent notice version read out" name="noticeVersion" pattern="[A-Za-z0-9._\-]+" />
          <Field
            label="Evidence reference (for example call:123)"
            name="evidenceRef"
            pattern="[A-Za-z][A-Za-z0-9:_\-]*"
          />
          <label className="mb-2 flex gap-3">
            <input required type="checkbox" /> Customer agreed that Rugo may store their details for this service
          </label>
          <label className="flex gap-3">
            <input name="providerContact" type="checkbox" /> Customer agreed that Rugo may contact providers for them
          </label>
          <label className="mt-2 flex gap-3">
            <input name="messaging" type="checkbox" /> Customer agreed to receive messages about this request
          </label>
        </fieldset>
      )}
      <fieldset className="mb-6">
        <legend className="mb-3 text-lg font-semibold">Request</legend>
        <Select
          label="Service"
          name="capabilityKey"
          options={capabilities.map((c) => ({ value: c.key, label: c.label }))}
        />
        <Select
          label="AC type"
          defaultValue={draft.applianceType}
          name="applianceType"
          options={optionsOf(['split', 'window', 'cassette', 'unknown'])}
        />
        <Select
          label="Problem"
          defaultValue={draft.issue}
          name="issue"
          options={optionsOf(['not_cooling', 'water_leak', 'noise', 'not_starting', 'servicing', 'other'])}
        />
        <Field label="Description" maxLength={1000} minLength={5} defaultValue={draft.description} name="description" />
        <Field label="Locality" minLength={2} defaultValue={draft.locality} name="locality" />
        <Field
          inputMode="numeric"
          label="PIN code"
          defaultValue={draft.pinCode}
          name="pinCode"
          pattern="[1-9][0-9]{5}"
        />
        <Field label="Preferred time" minLength={2} defaultValue={draft.preferredTime} name="preferredTime" />
      </fieldset>
      <FormError message={error} />
      <button className="button" disabled={busy} type="submit">
        {busy ? 'Saving…' : 'Create request'}
      </button>
    </form>
  );
}
