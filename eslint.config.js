// @ts-check
// Order matters: later blocks replace `no-restricted-imports` for the files they match,
// so the engine and AI blocks come last and repeat the raw-connection ban.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const PURE_ENGINES = ['safety-engine', 'nutrition-engine', 'metabolic-engine', 'portion-engine'];

/** Imports a pure engine may never use (ADR-0002): no I/O, no database, no AI. */
const IMPURE_IMPORTS = [
  {
    group: ['@familylife/database', '@familylife/database/*'],
    message: 'Engines are pure: no database access (ADR-0002).',
  },
  {
    group: ['@familylife/ai-orchestrator', '@familylife/ai-orchestrator/*'],
    message: 'Engines must not depend on AI (ADR-0002).',
  },
  {
    group: [
      'node:fs',
      'node:fs/*',
      'fs',
      'node:net',
      'node:http',
      'node:https',
      'node:child_process',
      'postgres',
      'pg',
      'drizzle-orm',
      'drizzle-orm/*',
    ],
    message: 'Engines are pure: no I/O (ADR-0002).',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/dist/**',
      'packages/database/drizzle/**',
      '**/next-env.d.ts',
      'docs/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
    ignores: ['packages/database/src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['postgres', 'pg'],
              message: 'Only @familylife/database may open a raw connection (ADR-0003).',
            },
          ],
        },
      ],
    },
  },
  {
    files: PURE_ENGINES.map((p) => `packages/${p}/src/**/*.ts`),
    rules: {
      'no-restricted-imports': ['error', { patterns: IMPURE_IMPORTS }],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Engines are pure: no network.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Engines never read a clock; pass `now` in.' },
      ],
    },
  },
  {
    files: ['packages/ai-orchestrator/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@familylife/database', '@familylife/database/*'],
              message: 'AI may call typed tools only; no database access (ADR-0002, ADR-0003).',
            },
            {
              group: ['**/publication*', '**/publisher*'],
              message: 'AI must never reach the publication service (ADR-0002).',
            },
            {
              group: ['postgres', 'pg', 'drizzle-orm', 'drizzle-orm/*'],
              message: 'AI may not open database connections.',
            },
          ],
        },
      ],
    },
  },
);
