import type { Actor } from '../../shared/actor';
import { AppError } from '../../shared/errors';

export const STAFF_ROLES = ['admin', 'supervisor', 'operator', 'reviewer'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export type Permission = 'customer:read' | 'customer:create' | 'consent:read' | 'consent:record';

const OPERATOR: readonly Permission[] = ['customer:read', 'customer:create', 'consent:read', 'consent:record'];

const GRANTS: Record<StaffRole, readonly Permission[]> = {
  admin: OPERATOR,
  supervisor: OPERATOR,
  operator: OPERATOR,
  reviewer: ['customer:read', 'consent:read'],
};

export const isStaffRole = (value: unknown): value is StaffRole => STAFF_ROLES.some((r) => r === value);

export function can(actor: Actor, permission: Permission): boolean {
  return actor.type === 'staff' && (GRANTS[actor.role] ?? []).includes(permission);
}

export function assertCan(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) throw new AppError('FORBIDDEN', 'You do not have permission to do this');
}
