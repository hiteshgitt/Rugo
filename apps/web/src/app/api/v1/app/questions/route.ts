import { typedQuestionInput } from '@rugo/core';
import { appRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

/** Ask a business a question by typing. The answer comes back like one asked on a call. */
export const POST = (request: Request): Promise<Response> =>
  appRoute(request, async ({ ctx }) =>
    json(await container().typedQuestions.ask(ctx, await readJson(request, typedQuestionInput)), 201),
  );
