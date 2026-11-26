import type { PaymentProvider, VerifiedPaymentEvent } from '@rugo/core';
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Moves no money. Used by tests and local development only. */
export function createSimulatedPayments(
  allowed: boolean,
  secret: string,
): PaymentProvider & { sign(body: string): string } {
  if (!allowed) throw new Error('Simulated payments are disabled in this environment');
  const sign = (body: string) => createHmac('sha256', secret).update(body).digest('hex');
  return {
    name: 'simulated',
    sign,
    createLink: async ({ paymentId }) => ({ providerRef: `sim_${paymentId}`, url: `https://pay.invalid/${paymentId}` }),
    createRefund: async () => undefined,
    verifyWebhook(body, signature) {
      const expected = Buffer.from(sign(body));
      const given = Buffer.from(signature);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
      return JSON.parse(body) as VerifiedPaymentEvent;
    },
  };
}
