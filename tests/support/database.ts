import { bootstrapDatabase } from '@rugo/db/bootstrap';
import { migrateDatabase } from '@rugo/db/migrate';
import pg from 'pg';

export const ADMIN_URL =
  process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres:local-admin@127.0.0.1:55447/postgres';

const withUser = (database: string, user: string, password: string) => {
  const url = new URL(ADMIN_URL);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
};
// Separate roles from development so tests never change its passwords.
export const ownerUrl = (database: string) => withUser(database, 'rugo_test_owner', 'local-owner');
export const appUrl = (database: string) => withUser(database, 'rugo_test_app', 'local-app');

/** Drops and rebuilds a disposable database. */
export async function resetDatabase(database: string): Promise<void> {
  if (!/^rugo_(test|e2e)$/.test(database)) throw new Error(`Refusing to reset ${database}`);
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${database} with (force)`);
  await admin.end();
  await bootstrapDatabase(ADMIN_URL, ownerUrl(database), appUrl(database));
  await migrateDatabase(ownerUrl(database), 'rugo_test_app');
}

/** The seeded pilot cap of 10 requests a day would stop the suites. */
export async function setDailyLimit(database: string, limit: number): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl(database) });
  await client.connect();
  await client.query(`update platform_controls set daily_limit = $1 where key = 'intake'`, [limit]);
  await client.end();
}
