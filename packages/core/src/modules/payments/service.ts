import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { Repositories, SafeMetadata, UnitOfWork } from '../../shared/ports';
import { canMovePayment, type PaymentProvider, type PaymentState } from './model';

/**
 * Phase 3 foundation: no route calls this, and the only provider is simulated. Live links are a separately
 * approved Phase 4 item. Only system actors may use it.
 */
export function createPaymentService(uow: UnitOfWork, provider: PaymentProvider) {
  function assertSystem(ctx: RequestContext) {
    if (ctx.actor.type !== 'system') throw new AppError('FORBIDDEN', 'Payments are system operations');
  }
  const audit = (
    repos: Repositories,
    ctx: RequestContext,
    action: string,
    objectId: string,
    metadata: SafeMetadata = {},
  ) =>
    repos.audit.append({
      actorType: ctx.actor.type,
      actorId: ctx.actor.id,
      action,
      objectType: 'payment',
      objectId,
      requestId: ctx.requestId,
      metadata,
    });

  return {
    async recordCharge(ctx: RequestContext, requestId: string) {
      assertSystem(ctx);
      return uow.run(async (repos) => {
        await repos.requests.lock(requestId);
        const approval = await repos.requests.latestApproval(requestId);
        if (!approval || approval.feePaise <= 0)
          throw new AppError('APPROVAL_REQUIRED', 'No approved execution fee to charge');
        const charge = await repos.payments.addCharge({
          requestId,
          approvalId: approval.id,
          amountPaise: approval.feePaise,
        });
        await audit(repos, ctx, 'charge.recorded', charge.id, { amountPaise: approval.feePaise });
        return charge;
      });
    },

    async reverseCharge(ctx: RequestContext, chargeId: string, reason: 'execution_failed' | 'goodwill' | 'error') {
      assertSystem(ctx);
      return uow.run(async (repos) => {
        if (!(await repos.payments.findCharge(chargeId))) throw new AppError('NOT_FOUND', 'Charge not found');
        const reversal = await repos.payments.addReversal(chargeId, reason);
        if (!reversal) throw new AppError('CONFLICT', 'Charge is already reversed');
        await audit(repos, ctx, 'charge.reversed', chargeId, { reason });
        return reversal;
      });
    },

    async issueLink(ctx: RequestContext, chargeId: string) {
      assertSystem(ctx);
      const payment = await uow.run(async (repos) => {
        const charge = await repos.payments.findCharge(chargeId);
        if (charge?.kind !== 'charge' || charge.reversed) throw new AppError('NOT_FOUND', 'No open charge');
        return repos.payments.openPayment(chargeId, provider.name, charge.amountPaise);
      });
      // Outside the transaction; a failure leaves CREATED and a retry reuses the same payment id.
      const link = await provider.createLink({
        paymentId: payment.id,
        amountPaise: payment.amountPaise,
        currency: 'INR',
      });
      await uow.run(async (repos) => {
        const locked = await repos.payments.lockPayment({ id: payment.id });
        if (!locked) throw new AppError('NOT_FOUND', 'Payment not found');
        await repos.payments.updatePayment(payment.id, {
          providerRef: link.providerRef,
          ...(locked.state === 'CREATED' ? { state: 'LINK_ISSUED' as const } : {}),
        });
        await audit(repos, ctx, 'payment.link_issued', payment.id);
      });
      return { paymentId: payment.id, url: link.url };
    },

    /** Issuing or opening a link never marks a payment paid; only this does, after signature verification. */
    async handleWebhook(ctx: RequestContext, rawBody: string, signature: string) {
      assertSystem(ctx);
      const event = provider.verifyWebhook(rawBody, signature);
      if (!event) throw new AppError('UNAUTHENTICATED', 'Invalid webhook signature');
      return uow.run(async (repos) => {
        const payment = await repos.payments.lockPayment({ provider: provider.name, providerRef: event.providerRef });
        // Not found is retryable: the event can arrive before the link reference is stored.
        if (!payment) throw new AppError('NOT_FOUND', 'Unknown payment');
        const refunds = await repos.payments.refunds(payment.id);
        let target: PaymentState | null = null;
        let result: string;
        if (event.kind === 'refunded') {
          const refund = refunds.find((r) => r.id === event.refundId);
          if (event.currency !== 'INR' || refund?.amountPaise !== event.amountPaise) result = 'mismatch';
          else {
            result = 'applied';
            const total = refunds.reduce(
              (sum, r) => sum + (r.state === 'SUCCEEDED' || r.id === refund.id ? r.amountPaise : 0),
              0,
            );
            if (total === payment.amountPaise) target = 'REFUNDED';
          }
        } else {
          const to: PaymentState = (
            { pending: 'PENDING', paid: 'PAID', failed: 'FAILED', expired: 'EXPIRED' } as const
          )[event.kind];
          if (event.currency !== 'INR' || event.amountPaise !== payment.amountPaise) result = 'mismatch';
          else if (!canMovePayment(payment.state, to)) result = 'ignored';
          else {
            result = 'applied';
            target = to;
          }
        }
        const fresh = await repos.payments.addEvent({
          paymentId: payment.id,
          provider: provider.name,
          eventId: event.eventId,
          kind: event.kind,
          amountPaise: event.amountPaise,
          result,
        });
        if (!fresh) return { result: 'duplicate', state: payment.state };
        if (result === 'applied' && event.refundId) await repos.payments.markRefunded(event.refundId);
        if (target) await repos.payments.updatePayment(payment.id, { state: target });
        await audit(repos, ctx, 'payment.event', payment.id, { kind: event.kind, result });
        return { result, state: target ?? payment.state };
      });
    },

    async requestRefund(ctx: RequestContext, paymentId: string, amountPaise: number) {
      assertSystem(ctx);
      const refund = await uow.run(async (repos) => {
        const payment = await repos.payments.lockPayment({ id: paymentId });
        if (payment?.state !== 'PAID' || !payment.providerRef)
          throw new AppError('INVALID_TRANSITION', 'Only a paid payment can be refunded');
        const already = (await repos.payments.refunds(paymentId)).reduce((sum, r) => sum + r.amountPaise, 0);
        if (!Number.isInteger(amountPaise) || amountPaise <= 0 || already + amountPaise > payment.amountPaise) {
          throw new AppError('VALIDATION_FAILED', 'Refund exceeds the amount paid');
        }
        const created = await repos.payments.addRefund(paymentId, amountPaise);
        await audit(repos, ctx, 'refund.requested', paymentId, { refundId: created.id, amountPaise });
        return { id: created.id, providerRef: payment.providerRef };
      });
      await provider.createRefund({ refundId: refund.id, providerRef: refund.providerRef, amountPaise });
      return { id: refund.id };
    },
  };
}
export type PaymentService = ReturnType<typeof createPaymentService>;
