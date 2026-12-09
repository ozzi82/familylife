# 0007 — Dependency versions for the Milestone 1 scaffold

**Status:** Proposed (2026-12-09)

## Context
CLAUDE.md requires choosing compatible stable versions after checking official sources rather than from memory (M1-01).

## How versions were chosen
- Latest published versions and peer-dependency ranges were read from the npm registry on 2026-12-09 (`npm view <pkg> version`, `peerDependencies`, `engines`).
- Where the newest release conflicts with a peer range, the newest compatible release was taken.
- Exact versions are pinned (`save-exact`), with a lockfile, and installed with `--frozen-lockfile` in CI.
- Setup and API guidance pages (Next.js, Drizzle with RLS, Supabase SSR auth, pg-boss) still have to be read when each integration is built; that has **not** been done for every item yet and is tracked below.

| Dependency | Version | Note |
|---|---|---|
| Node.js | 22.x (local 22.23.4) | Required by pg-boss (>=22.12) and Vitest 5 |
| pnpm | 10.14.0 | Installed locally; newer 12.x exists, upgrade is a separate change |
| TypeScript | 6.0.3 | 7.0.2 exists, but typescript-eslint 8.75.0 requires `<6.1.0` |
| Next.js | 16.5.1 | Requires Node >=20.9 |
| React / React DOM | 19.3.1 | Within Next's peer range |
| @types/react / @types/react-dom | 19.3.3 / 19.3.0 | |
| drizzle-orm / drizzle-kit | 0.45.4 / 0.31.11 | |
| postgres (postgres.js) | 4.3.0 | Within drizzle-orm's peer range (>=3) |
| Zod | 4.6.7 | |
| Vitest | 5.1.2 | |
| @playwright/test | 1.65.2 | Within Next's peer range |
| pg-boss | 12.41.0 | Postgres queue (ADR-0005) |
| ESLint / @eslint/js / typescript-eslint | 10.16.0 / 10.0.1 / 8.75.0 | |
| Prettier | 3.10.2 | |
| @types/node | 22.20.7 | Matches the Node major |
| tsx | 4.23.15 | Worker runtime |
| Supabase (`@supabase/supabase-js`, `@supabase/ssr`) | 2.120.0 / 0.12.7 (latest at check) | Not installed yet; added with M1-13 after reading current Supabase SSR docs |

## Module boundaries
`eslint-plugin-boundaries` was considered; the built-in `no-restricted-imports`, `no-restricted-globals` and `no-restricted-properties` rules cover ADR-0002 with less configuration, and a test (`tests/module-boundaries.test.ts`) proves they fire.

## Still to verify
- Supabase guidance for Drizzle with RLS (ADR-0003), before M1-08 is called done.
- Next.js `output: 'standalone'` deployment guidance, before any hosted environment.
