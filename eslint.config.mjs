import next from 'eslint-config-next/core-web-vitals';
import tseslint from 'typescript-eslint';

const forbid = (patterns, message) => ({
  'no-restricted-imports': ['error', { patterns: [{ group: patterns, message }] }],
});

export default tseslint.config(
  {
    ignores: [
      '**/.next/**',
      '**/.expo/**',
      '**/node_modules/**',
      '**/next-env.d.ts',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  ...tseslint.configs.recommended,
  ...next.map((c) => ({
    ...c,
    files: ['apps/web/**/*.{ts,tsx}'],
    settings: { ...c.settings, next: { rootDir: 'apps/web' }, react: { version: '19' } },
  })),
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
    },
  },
  {
    // Full navigation after auth changes is deliberate: it discards the client router cache.
    files: ['apps/web/src/components/*.tsx'],
    rules: { '@next/next/no-location-assign-relative-destination': 'off' },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: forbid(
      [
        'next',
        'next/*',
        'react',
        'react/*',
        'drizzle-orm',
        'drizzle-orm/*',
        'pg',
        'pg-boss',
        'better-auth',
        'better-auth/*',
        '@rugo/*',
      ],
      'core stays free of frameworks, storage and vendor SDKs; add a port instead.',
    ),
  },
  {
    files: ['apps/web/src/components/**/*.{ts,tsx}'],
    rules: forbid(
      ['@rugo/*', '**/server/*', 'pg', 'drizzle-orm'],
      'UI components call the API; they never import server code.',
    ),
  },
  {
    files: ['packages/db/**/*.ts'],
    rules: forbid(['next', 'next/*', 'react', '@rugo/config'], 'db implements core ports only.'),
  },
);
