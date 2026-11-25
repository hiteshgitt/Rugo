import { AppError } from '@rugo/core';
import { randomUUID } from 'node:crypto';
import { failure, json } from '../../../../server/api';
import { container } from '../../../../server/container';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  try {
    await container().pool.query('select 1');
    return json({ status: 'ok' });
  } catch (err) {
    const requestId = randomUUID();
    container().log.error({ err, requestId }, 'health check failed');
    return failure(new AppError('UNAVAILABLE', 'Service is unavailable'), requestId);
  }
}
