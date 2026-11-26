import { defineConfig } from '@playwright/test';
import { appUrl } from './tests/support/database';

const url = 'http://localhost:3100';

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: url, trace: 'retain-on-failure', ...(process.env.CI ? {} : { channel: 'chrome' }) },
  // Needs `pnpm build` first. The database is rebuilt before the server starts.
  webServer: {
    command: 'tsx tests/support/prepare-e2e.ts && pnpm --filter @rugo/web start --port 3100',
    url: `${url}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      DATABASE_URL: appUrl('rugo_e2e'),
      APP_URL: url,
      AUTH_SECRET: 'e2e-only-secret-e2e-only-secret-000000',
      LOG_LEVEL: 'warn',
      SIMULATION_ENABLED: 'true',
    },
  },
});
