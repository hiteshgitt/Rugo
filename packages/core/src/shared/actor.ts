import type { StaffRole } from '../modules/access/permissions';

export type Actor =
  | { type: 'staff'; id: string; role: StaffRole }
  | { type: 'system'; id: string }
  /** A customer acting through a scoped link. Holds no staff permission. */
  | { type: 'customer'; id: string };

export interface RequestContext {
  actor: Actor;
  requestId: string;
}
