import { linkApprovalInput } from '@rugo/core';
import { customerRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const POST = (request: Request): Promise<Response> =>
  customerRoute(request, async (requestId) =>
    json(await container().fulfilment.approveByLink(await readJson(request, linkApprovalInput), requestId)),
  );
