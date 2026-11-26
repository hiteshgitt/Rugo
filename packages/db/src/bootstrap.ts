import pg from 'pg';

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;
const parts = (url: string) => {
  const u = new URL(url);
  return {
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.slice(1),
  };
};

/** Creates the owner role, restricted app role and database if missing. Local and CI use. */
export async function bootstrapDatabase(adminUrl: string, ownerUrl: string, appUrl: string): Promise<void> {
  const owner = parts(ownerUrl);
  const app = parts(appUrl);
  if (owner.database !== app.database) throw new Error('Owner and app URLs must name the same database');
  if (owner.user === app.user) throw new Error('Owner and app roles must differ');
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    for (const { user, password } of [owner, app]) {
      const exists = await client.query('select 1 from pg_roles where rolname = $1', [user]);
      const verb = exists.rowCount ? 'alter' : 'create';
      await client.query(
        `${verb} role ${ident(user)} login nosuperuser nocreatedb nocreaterole password ${pg.escapeLiteral(password)}`,
      );
    }
    const db = await client.query('select 1 from pg_database where datname = $1', [owner.database]);
    if (!db.rowCount) await client.query(`create database ${ident(owner.database)} owner ${ident(owner.user)}`);
  } finally {
    await client.end();
  }
}
