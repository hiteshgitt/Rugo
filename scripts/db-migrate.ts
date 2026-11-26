import { migrateDatabase } from '@rugo/db/migrate';
import { requireEnv, run } from './env';

run(async () => {
  await migrateDatabase(
    requireEnv('MIGRATION_DATABASE_URL'),
    decodeURIComponent(new URL(requireEnv('DATABASE_URL')).username),
  );
  console.log('Migrations and grants applied');
});
