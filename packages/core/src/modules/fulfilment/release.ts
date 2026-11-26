import type { RequestContext } from '../../shared/actor';
import type { Repositories } from '../../shared/ports';

/**
 * Called when a request closes early. An unconfirmed booking is simply cancelled; a confirmed one stays
 * CANCEL_REQUESTED until the provider has been told, because the provider still expects the visit.
 */
export async function releaseBooking(repos: Repositories, ctx: RequestContext, requestId: string): Promise<void> {
  const booking = await repos.fulfilment.latestBooking(requestId);
  if (!booking || (booking.state !== 'PENDING' && booking.state !== 'CONFIRMED')) return;
  const state = booking.state === 'CONFIRMED' ? 'CANCEL_REQUESTED' : 'CANCELLED';
  await repos.fulfilment.updateBooking(booking.id, { state });
  await repos.fulfilment.addBookingEvent(booking.id, {
    type: state,
    actorId: ctx.actor.id,
    attemptId: null,
    evidenceRef: null,
  });
}
