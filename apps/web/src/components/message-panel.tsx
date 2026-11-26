'use client';

import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { z } from 'zod';
import { FormError, Select } from './form-parts';
import { useAction } from './use-action';

export function MessagePanel({ requestId }: { requestId: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if ((await run('POST', `/service-requests/${requestId}/messages`, body, z.unknown())) !== null) router.refresh();
  }
  return (
    <form className="panel" onSubmit={submit}>
      <h3 className="mb-2 font-semibold">Message the customer</h3>
      <Select
        label="Message"
        name="template"
        options={[
          { value: 'request_status', label: 'Request status' },
          { value: 'contact_verify', label: 'Confirm their number' },
        ]}
      />
      <Select
        label="Channel"
        name="channel"
        options={[
          { value: 'sms', label: 'SMS' },
          { value: 'whatsapp', label: 'WhatsApp' },
        ]}
      />
      <FormError message={error} />
      <button className="button-quiet" disabled={busy} type="submit">
        Queue message
      </button>
    </form>
  );
}
