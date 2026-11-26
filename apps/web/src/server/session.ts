import { AppError, isStaffRole, type Actor } from '@rugo/core';
import { container } from './container';

export interface StaffSession {
  actor: Extract<Actor, { type: 'staff' }>;
  name: string;
  mfaEnabled: boolean;
}

export async function readSession(headers: Headers): Promise<StaffSession | null> {
  const session = await container().auth.api.getSession({ headers });
  if (!session) return null;
  const { user } = session;
  if (user.disabledAt || !isStaffRole(user.role)) return null;
  return {
    actor: { type: 'staff', id: user.id, role: user.role },
    name: user.name,
    mfaEnabled: user.twoFactorEnabled === true,
  };
}

/** The server boundary: every staff API goes through here. */
export async function requireStaff(headers: Headers): Promise<StaffSession> {
  const session = await readSession(headers);
  if (!session) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  if (!session.mfaEnabled) throw new AppError('MFA_REQUIRED', 'Set up two-factor authentication first');
  return session;
}
