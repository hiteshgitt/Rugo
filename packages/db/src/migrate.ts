import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { installJobs } from './jobs';

const APPEND_ONLY = [
  'audit_events',
  'consent_records',
  'task_events',
  'approvals',
  'provider_contact_attempts',
  'verification_events',
  'booking_events',
  'execution_charges',
  'payment_events',
  'task_costs',
];
const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Applies migrations, then grants the restricted application role only what it needs. Idempotent. */
export async function migrateDatabase(ownerUrl: string, appRole: string): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
    await migrate(drizzle(client), { migrationsFolder });
    await installJobs(ownerUrl);
    const role = ident(appRole);
    await client.query('begin');
    await client.query(`
      revoke create on schema public from public;
      grant usage on schema public, pgboss to ${role};
      grant select, insert, update, delete on all tables in schema public, pgboss to ${role};
      grant usage, select on all sequences in schema public, pgboss to ${role};
      grant execute on all functions in schema pgboss to ${role};
    `);
    for (const table of APPEND_ONLY)
      await client.query(`revoke update, delete, truncate on ${ident(table)} from ${role}`);
    await client.query(`revoke update, truncate on provider_quotes from ${role}`);
    await client.query('commit');
  } finally {
    await client.end();
  }
}
