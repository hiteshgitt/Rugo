import type { StaffRole } from '../modules/access/permissions';

export type Actor = { type: 'staff'; id: string; role: StaffRole } | { type: 'system'; id: string };

export interface RequestContext {
  actor: Actor;
  requestId: string;
}
