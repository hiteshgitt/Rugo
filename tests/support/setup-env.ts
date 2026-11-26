import { appUrl } from './database';

process.env.DATABASE_URL = appUrl('rugo_test');
process.env.APP_URL = 'http://localhost:3000';
process.env.AUTH_SECRET = 'test-only-secret-test-only-secret-0000';
process.env.LOG_LEVEL = 'silent';
process.env.SIMULATION_ENABLED = 'true';
