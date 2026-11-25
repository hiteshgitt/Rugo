import { hashPassword } from 'better-auth/crypto';
import { randomBytes, randomUUID } from 'node:crypto';
import { createDatabase, schema } from '@rugo/db';
import { STAFF_ROLES, isStaffRole } from '@rugo/core';

async function main(): Promise<void> {
  const [email, role, ...nameParts] = process.argv.slice(2).filter((a) => a !== '--');
  const url = process.env.DATABASE_URL;
  if (!email?.includes('@') || !isStaffRole(role) || !nameParts.length || !url) {
    throw new Error(`Usage: pnpm staff:create <email> <${STAFF_ROLES.join('|')}> <name>  (DATABASE_URL required)`);
  }
  const password = randomBytes(18).toString('base64url');
  const { db, pool } = createDatabase(url, () => undefined, 1);
  try {
    await db.transaction(async (tx) => {
      const id = randomUUID();
      await tx.insert(schema.staffUsers).values({ id, email: email.toLowerCase(), role, name: nameParts.join(' ') });
      await tx.insert(schema.staffAccounts).values({
        userId: id,
        accountId: id,
        providerId: 'credential',
        password: await hashPassword(password),
      });
      await tx.insert(schema.auditEvents).values({
        actorType: 'system',
        actorId: 'cli:create-staff',
        action: 'staff.created',
        objectType: 'staff',
        objectId: id,
        requestId: randomUUID(),
        metadata: { role },
      });
    });
  } finally {
    await pool.end();
  }
  console.log(`Created. One-time display of the password: ${password}\nMFA setup is required at first sign-in.`);
}

main().catch((error: unknown) => {
  const cause = error instanceof Error ? error.cause : undefined;
  const duplicate = cause instanceof Error && 'code' in cause && cause.code === '23505';
  console.error(
    duplicate
      ? 'A staff member with this email already exists'
      : error instanceof Error && !('params' in error)
        ? error.message
        : 'Database error',
  );
  process.exitCode = 1;
});
