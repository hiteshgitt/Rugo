import { useId, type ComponentProps } from 'react';

export function Field({ label, ...input }: { label: string } & ComponentProps<'input'>) {
  const id = useId();
  return (
    <div className="mb-4">
      <label className="mb-1 block font-medium" htmlFor={id}>
        {label}
      </label>
      <input className="field" id={id} required {...input} />
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  return (
    <p aria-live="assertive" className="mb-4 text-danger empty:mb-0">
      {message}
    </p>
  );
}

export function CodeField() {
  return (
    <Field
      autoComplete="one-time-code"
      inputMode="numeric"
      label="6-digit code"
      maxLength={6}
      name="code"
      pattern="[0-9]{6}"
    />
  );
}
