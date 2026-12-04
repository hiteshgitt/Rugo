import { z } from 'zod';
import { customerRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

const input = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  language: z.enum(['mr', 'hi', 'en']),
});

/** The shop picks the language of its page and Telegram messages. */
export const POST = (request: Request): Promise<Response> =>
  customerRoute(request, async () => {
    const { token, language } = await readJson(request, input);
    return json(await container().shopInbox.setLanguage(token, { language }));
  });
