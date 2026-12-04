import { rateAnswerInput } from '@rugo/core';
import { z } from 'zod';
import { appRoute, json, readJson } from '../../../../../../../server/api';
import { container } from '../../../../../../../server/container';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

/** The customer rates a business's answer to their question: helpful, or wrong / out of date. Once. */
export const PUT = (request: Request, { params }: Params): Promise<Response> =>
  appRoute(request, async ({ ctx }) => {
    const id = z.uuid().parse((await params).id);
    return json(await container().customerApp.rateAnswer(ctx, id, await readJson(request, rateAnswerInput)));
  });
