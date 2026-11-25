import type { Actor } from '../../shared/actor';
import { AppError } from '../../shared/errors';

export const STAFF_ROLES = ['admin', 'supervisor', 'operator', 'reviewer'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export type Permission =
  | 'customer:read'
  | 'customer:create'
  | 'consent:read'
  | 'consent:record'
  | 'request:read'
  | 'request:write'
  | 'case:resolve'
  | 'ops:read'
  | 'metrics:read'
  | 'privacy:manage'
  | 'control:manage'
  | 'business:read'
  | 'business:write'
  | 'business:verify';

const REVIEWER: readonly Permission[] = ['customer:read', 'consent:read', 'request:read', 'business:read', 'ops:read'];
const OPERATOR: readonly Permission[] = [
  ...REVIEWER,
  'customer:create',
  'consent:record',
  'request:write',
  'business:write',
];
const SUPERVISOR: readonly Permission[] = [
  ...OPERATOR,
  'business:verify',
  'case:resolve',
  'metrics:read',
  'privacy:manage',
];
const ADMIN: readonly Permission[] = [...SUPERVISOR, 'control:manage'];

const GRANTS: Record<StaffRole, readonly Permission[]> = {
  admin: ADMIN,
  supervisor: SUPERVISOR,
  operator: OPERATOR,
  reviewer: REVIEWER,
};

export const isStaffRole = (value: unknown): value is StaffRole => STAFF_ROLES.some((r) => r === value);

export function can(actor: Actor, permission: Permission): boolean {
  return actor.type === 'staff' && (GRANTS[actor.role] ?? []).includes(permission);
}

export function assertCan(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) throw new AppError('FORBIDDEN', 'You do not have permission to do this');
}
