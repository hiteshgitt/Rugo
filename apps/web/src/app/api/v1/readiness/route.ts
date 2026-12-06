import { confirmCheckInput } from '@rugo/core';
import { json, readJson, staffRoute } from '../../../../server/api';
import { container } from '../../../../server/container';
import { requireStaff } from '../../../../server/session';

/** An admin confirms (or takes back) a pilot readiness item that only a person can check. */
export const PUT = (request: Request): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    const { name } = await requireStaff(request.headers);
    await container().readiness.confirm(ctx, await readJson(request, confirmCheckInput), name);
    return json({ ok: true });
  });
