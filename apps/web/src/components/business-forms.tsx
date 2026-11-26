'use client';

import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { z } from 'zod';
import { Field, FormError, optionsOf, Select } from './form-parts';
import { useAction } from './use-action';

export function NewBusinessForm() {
  const router = useRouter();
  const { run, busy, error } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = {
      ...Object.fromEntries(new FormData(form)),
      category: 'ac_repair',
      city: 'Pune',
      sourceKey: 'provider_direct',
    };
    if ((await run('POST', '/businesses', body, z.unknown())) !== null) {
      form.reset();
      router.refresh();
    }
  }
  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="mb-2 font-semibold">Add an AC repair provider in Pune</h2>
      <p className="mb-3">Only add details the provider gave you directly. Do not copy from maps or directories.</p>
      <Field label="Business name" maxLength={120} minLength={2} name="name" />
      <Field inputMode="tel" label="Mobile number" name="phone" />
      <Field label="Locality" minLength={2} name="locality" />
      <Field label="Source reference (for example visit-2026-11-25-1)" name="externalRef" pattern="[A-Za-z0-9:._\-]+" />
      <FormError message={error} />
      <button className="button" disabled={busy} type="submit">
        Add provider
      </button>
    </form>
  );
}

export function VerificationForm({ id }: { id: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if ((await run('POST', `/businesses/${id}/verifications`, body, z.unknown())) !== null) router.refresh();
  }
  return (
    <details className="mt-2">
      <summary className="cursor-pointer underline">Update trust</summary>
      <form className="mt-3" onSubmit={submit}>
        <Select label="Level" name="level" options={optionsOf(['contact_confirmed', 'identity_checked'])} />
        <Select label="Decision" name="status" options={optionsOf(['granted', 'revoked'])} />
        <Field label="Evidence reference" name="evidenceRef" pattern="[A-Za-z][A-Za-z0-9:_\-]*" />
        <FormError message={error} />
        <button className="button-quiet" disabled={busy} type="submit">
          Save
        </button>
      </form>
    </details>
  );
}
