'use client';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-6 py-24" role="alert">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="mt-2">Nothing was confirmed. You can try again.</p>
      <button className="button mt-4" onClick={reset} type="button">
        Try again
      </button>
    </main>
  );
}
