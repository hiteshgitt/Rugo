import { bootstrapDatabase } from '@rugo/db/bootstrap';
import { requireEnv, run } from './env';

run(async () => {
  await bootstrapDatabase(
    requireEnv('ADMIN_DATABASE_URL'),
    requireEnv('MIGRATION_DATABASE_URL'),
    requireEnv('DATABASE_URL'),
  );
  console.log('Roles and database ready');
});
