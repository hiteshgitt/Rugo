import { hashPassword } from 'better-auth/crypto';
import { createDatabase, schema } from '@rugo/db';
import { and, eq } from 'drizzle-orm';
import { randomBytes, randomUUID } from 'node:crypto';

const ACTIONS = ['disable', 'enable', 'reset-password', 'reset-mfa'] as const;

/** Account recovery. Confirm the person's identity outside Rugo first. Every action signs them out. */
async function main(): Promise<void> {
  const [email, action] = process.argv.slice(2).filter((a) => a !== '--');
  const url = process.env.DATABASE_URL;
  if (!email || !ACTIONS.some((a) => a === action) || !url)
    throw new Error(`Usage: pnpm staff:manage <email> <${ACTIONS.join('|')}>`);
  const password = randomBytes(18).toString('base64url');
  const { db, pool } = createDatabase(url, () => undefined, 1);
  try {
    await db.transaction(async (tx) => {
      const { staffUsers: users, staffAccounts: accounts, staffSessions: sessions, staffTwoFactors: factors } = schema;
      const [user] = await tx.select().from(users).where(eq(users.email, email.toLowerCase())).for('update');
      if (!user) throw new Error('No staff member has this email');
      if (action === 'disable') await tx.update(users).set({ disabledAt: new Date() }).where(eq(users.id, user.id));
      if (action === 'enable') await tx.update(users).set({ disabledAt: null }).where(eq(users.id, user.id));
      if (action === 'reset-password') {
        await tx
          .update(accounts)
          .set({ password: await hashPassword(password) })
          .where(and(eq(accounts.userId, user.id), eq(accounts.providerId, 'credential')));
      }
      if (action === 'reset-mfa') {
        await tx.delete(factors).where(eq(factors.userId, user.id));
        await tx.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, user.id));
      }
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      await tx.insert(schema.auditEvents).values({
        actorType: 'system',
        actorId: 'cli:manage-staff',
        action: `staff.${action}`,
        objectType: 'staff',
        objectId: user.id,
        requestId: randomUUID(),
        metadata: {},
      });
    });
  } finally {
    await pool.end();
  }
  console.log(action === 'reset-password' ? `Done. One-time display of the new password: ${password}` : 'Done.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error && !('params' in error) ? error.message : 'Database error');
  process.exitCode = 1;
});
