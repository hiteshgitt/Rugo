import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const config: NextConfig = {
  // Only the container build sets this; local `next start` and the tests are unchanged.
  ...(process.env.NEXT_OUTPUT === 'standalone' && {
    output: 'standalone' as const,
    outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  }),
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@rugo/adapters', '@rugo/config', '@rugo/core', '@rugo/db'],
  serverExternalPackages: ['pino', 'pg', 'pg-boss'],
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    },
    // The staff voice test and the app's Talk to Rugo page are the only pages that may use the microphone.
    {
      source: '/:path(staff/voice-test|talk)',
      headers: [{ key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' }],
    },
  ],
};

export default config;
