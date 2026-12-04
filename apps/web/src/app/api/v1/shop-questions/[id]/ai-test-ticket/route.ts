import { createBusinessTestTicket } from '@rugo/config';
import { AppError, assertCan } from '@rugo/core';
import { z } from 'zod';
import { json, staffRoute } from '../../../../../../server/api';
import { container } from '../../../../../../server/container';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

/** A one-minute ticket for testing Rugo's AI phoning a business: the staff member answers as the business. */
export const POST = (request: Request, { params }: Params): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    const gateway = container().voiceGateway;
    if (!gateway) throw new AppError('NOT_FOUND', 'Not found');
    assertCan(ctx.actor, 'request:write');
    const id = z.uuid().parse((await params).id);
    return json({ url: gateway.url, ticket: createBusinessTestTicket(gateway.secret, ctx.actor.id, id) }, 201);
  });
