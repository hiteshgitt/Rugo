import { z } from 'zod';
import type { RequestContext } from '../../shared/actor';
import { AppError } from '../../shared/errors';
import { runIdempotent } from '../../shared/idempotency';
import type { Repositories, UnitOfWork } from '../../shared/ports';
import { assertCan } from '../access/permissions';

/** Switches for the pilot. Cancelling, support and privacy work are never switched off. */
export const CONTROL_KEYS = ['intake', 'provider_contact', 'purchase_approval', 'messaging', 'voice_agent'] as const;
export type ControlKey = (typeof CONTROL_KEYS)[number];
export interface Control {
  key: ControlKey;
  enabled: boolean;
  /** Daily new-request cap; only `intake` uses it. */
  dailyLimit: number | null;
}

export const controlInput = z.strictObject({
  enabled: z.boolean(),
  dailyLimit: z.int().min(0).max(10_000).nullable(),
  reasonRef: z.string().regex(/^[A-Za-z][A-Za-z0-9:_-]{0,99}$/),
});

export interface ControlRepository {
  list(): Promise<Control[]>;
  find(key: ControlKey): Promise<Control | null>;
  /** Row lock, so the daily cap is counted one request at a time. */
  lock(key: ControlKey): Promise<Control | null>;
  update(key: ControlKey, change: Pick<Control, 'enabled' | 'dailyLimit'>): Promise<void>;
  requestsCreatedSince(since: Date): Promise<number>;
}

/** A missing row counts as off. */
export const isOn = async (repos: Repositories, key: ControlKey): Promise<boolean> =>
  (await repos.controls.find(key))?.enabled === true;

export async function requireOn(repos: Repositories, key: ControlKey): Promise<void> {
  if (!(await isOn(repos, key)))
    throw new AppError('UNAVAILABLE', `Switched off by an administrator: ${key.replaceAll('_', ' ')}`);
}

const IST_OFFSET_MS = 5.5 * 3_600_000;
export function startOfIstDay(now: Date): Date {
  const day = 86_400_000;
  return new Date(Math.floor((now.getTime() + IST_OFFSET_MS) / day) * day - IST_OFFSET_MS);
}

export async function requireIntakeCapacity(repos: Repositories, now: Date): Promise<void> {
  const control = await repos.controls.lock('intake');
  if (!control?.enabled) throw new AppError('UNAVAILABLE', 'Switched off by an administrator: intake');
  if (
    control.dailyLimit !== null &&
    (await repos.controls.requestsCreatedSince(startOfIstDay(now))) >= control.dailyLimit
  ) {
    throw new AppError('UNAVAILABLE', 'Today’s request limit has been reached');
  }
}

export function createControlService(uow: UnitOfWork) {
  return {
    list(ctx: RequestContext) {
      assertCan(ctx.actor, 'ops:read');
      return uow.run((repos) => repos.controls.list());
    },
    set(ctx: RequestContext, key: ControlKey, input: z.infer<typeof controlInput>, idempotencyKey: string | null) {
      assertCan(ctx.actor, 'control:manage');
      return runIdempotent(
        uow,
        { scope: `control.set:${ctx.actor.id}:${key}`, key: idempotencyKey, request: input },
        async (repos) => {
          if (!(await repos.controls.lock(key))) throw new AppError('NOT_FOUND', 'Control not found');
          await repos.controls.update(key, { enabled: input.enabled, dailyLimit: input.dailyLimit });
          await repos.audit.append({
            actorType: ctx.actor.type,
            actorId: ctx.actor.id,
            action: 'control.changed',
            objectType: 'control',
            objectId: key,
            requestId: ctx.requestId,
            metadata: { enabled: input.enabled, dailyLimit: input.dailyLimit, reasonRef: input.reasonRef },
          });
          return { key };
        },
      );
    },
  };
}
export type ControlService = ReturnType<typeof createControlService>;
