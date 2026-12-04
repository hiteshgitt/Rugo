import { z } from 'zod';
import { customerRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

const input = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  questionId: z.uuid(),
  answer: z.unknown(),
  price: z.unknown().optional(),
});

/** A shop answers a customer's question on its own Rugo page. The link token is the credential. */
export const POST = (request: Request): Promise<Response> =>
  customerRoute(request, async (requestId) => {
    const { token, questionId, answer, price } = await readJson(request, input);
    const body = price === undefined ? { answer } : { answer, price };
    return json(await container().shopInbox.answer(token, questionId, body, requestId), 201);
  });
