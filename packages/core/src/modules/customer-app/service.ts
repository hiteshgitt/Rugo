import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import type { UnitOfWork } from '../../shared/ports';
import { currentConsents } from '../consent/consent';

/** What a signed-in customer may see and change about themselves in the app. Never another customer's data. */
export function createCustomerAppService(uow: UnitOfWork) {
  const ownId = (ctx: RequestContext) => {
    if (ctx.actor.type !== 'customer') throw new AppError('FORBIDDEN', 'Customers only');
    return ctx.actor.id;
  };
  return {
    async me(ctx: RequestContext) {
      const id = ownId(ctx);
      return uow.run(async (repos) => {
        const customer = await repos.customers.findById(id);
        if (customer?.status !== 'active') throw new AppError('NOT_FOUND', 'Account not found');
        return {
          id: customer.id,
          displayName: customer.displayName,
          preferredLanguage: customer.preferredLanguage,
          city: customer.city,
          pinCode: customer.pinCode,
          phones: customer.contacts
            .filter((c) => c.channel === 'phone')
            .map((c) => ({ number: c.normalized, verified: c.verifiedAt !== null })),
          consents: currentConsents(await repos.consents.list(id)),
        };
      });
    },
  };
}
