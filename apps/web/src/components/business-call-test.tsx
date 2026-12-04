'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useLiveCall, type Ticket } from './live-call';

/**
 * Staff test of Rugo's AI phoning a business: you answer as the business (headphones help), the AI asks the
 * customer's question and records what you say. Nothing is dialled and the customer sees nothing until confirmed.
 */
export function BusinessCallTest({ id }: { id: string }) {
  const router = useRouter();
  const { lines, status, call, hangUp } = useLiveCall(async (): Promise<Ticket> => {
    const response = await fetch(`/api/v1/shop-questions/${id}/ai-test-ticket`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    const payload = (await response.json()) as { data?: Ticket; error?: { message: string } };
    if (!payload.data) throw new Error(payload.error?.message ?? 'Could not start the test');
    return payload.data;
  });
  // Show what the AI recorded once the call ends.
  useEffect(() => {
    if (status === 'ended') router.refresh();
  }, [status, router]);
  const onCall = status === 'on-call' || status === 'connecting';
  return (
    <div className="mt-2 rounded border border-ink/20 p-3">
      <button className="button" type="button" onClick={() => (onCall ? hangUp() : void call(false))}>
        {onCall ? 'Hang up' : "Test: Rugo's AI calls (you play the business)"}
      </button>
      {status === 'connecting' && <span role="status"> Connecting…</span>}
      {status === 'on-call' && <span role="status"> Say “Hello” as the business would.</span>}
      {lines.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {lines.map((l) => (
            <li key={l.id}>
              <span className="font-semibold">
                {l.who === 'Caller' ? 'Business (you)' : l.who === 'Rugo' ? "Rugo's AI" : ''}
              </span>{' '}
              {l.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
