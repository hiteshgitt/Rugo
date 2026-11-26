'use client';

import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { z } from 'zod';
import { Field, FormError, optionsOf, Select } from './form-parts';
import { useAction } from './use-action';

interface Requirements {
  applianceType: string;
  issue: string;
  description: string;
  locality: string;
  pinCode: string;
  preferredTime: string;
}

export function RequirementsForm({ id, version, value }: { id: string; version: number; value: Requirements }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const requirements = Object.fromEntries(new FormData(event.currentTarget));
    const result = await run('PATCH', `/service-requests/${id}`, { version, requirements }, z.unknown());
    if (result !== null) router.refresh();
  }
  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="mb-2 font-semibold">Edit details</h2>
      <Select
        defaultValue={value.applianceType}
        label="AC type"
        name="applianceType"
        options={optionsOf(['split', 'window', 'cassette', 'unknown'])}
      />
      <Select
        defaultValue={value.issue}
        label="Problem"
        name="issue"
        options={optionsOf(['not_cooling', 'water_leak', 'noise', 'not_starting', 'servicing', 'other'])}
      />
      <Field defaultValue={value.description} label="Description" maxLength={1000} minLength={5} name="description" />
      <Field defaultValue={value.locality} label="Locality" name="locality" />
      <Field defaultValue={value.pinCode} label="PIN code" name="pinCode" pattern="[1-9][0-9]{5}" />
      <Field defaultValue={value.preferredTime} label="Preferred time" name="preferredTime" />
      <FormError message={error} />
      <button className="button-quiet" disabled={busy} type="submit">
        Save details
      </button>
    </form>
  );
}
