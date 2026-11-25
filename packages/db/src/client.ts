import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

export function createDatabase(
  url: string,
  onPoolError: (error: Error) => void,
  max = 10,
): { db: Database; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: url, max, connectionTimeoutMillis: 5_000, statement_timeout: 15_000 });
  // Without a listener an idle connection drop crashes the process.
  pool.on('error', onPoolError);
  return { db: drizzle(pool, { schema }), pool };
}
