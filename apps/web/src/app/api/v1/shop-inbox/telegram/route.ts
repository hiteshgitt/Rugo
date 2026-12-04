import { AppError } from '@rugo/core';
import { z } from 'zod';
import { customerRoute, json, readJson } from '../../../../../server/api';
import { container } from '../../../../../server/container';

const input = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

/** A one-time Telegram link for the shop: opening it and pressing Start links its chat to Rugo's shop bot. */
export const POST = (request: Request): Promise<Response> =>
  customerRoute(request, async () => {
    const { token } = await readJson(request, input);
    const bot = container().env.SHOP_TELEGRAM_BOT_NAME;
    if (!bot) throw new AppError('UNAVAILABLE', 'Telegram messages are not switched on yet');
    const code = await container().shopInbox.telegramCode(token);
    if (!code) throw new AppError('NOT_FOUND', 'This link is not available');
    return json({ url: `https://t.me/${bot}?start=${code}` });
  });
