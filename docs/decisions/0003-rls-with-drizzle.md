# 0003 — Enforcing RLS with Drizzle and database roles

**Status:** Proposed (2026-12-09). Safety/security-critical: needs independent review.

## Context
Supabase RLS policies are evaluated against the JWT when queries go through PostgREST. A server-side Drizzle connection usually uses a privileged role that bypasses RLS, which would make "RLS defense in depth" a no-op.

## Decision
Postgres roles:

| Role | Used by | Rights |
|---|---|---|
| `owner` | Migrations only | DDL; never used at runtime |
| `app_user` | All user-scoped requests | Subject to RLS; no INSERT/UPDATE on validation records, published recommendations, safety rules, ingredient versions |
| `publisher` | Publication service only | INSERT validation records and published recommendations; cannot edit safety rules or ingredient data |
| `curator` | Admin review tooling | Writes ingredient/recipe versions via review workflow; every write audited |
| `worker` | Background jobs | Scoped per job type; invalidation and delivery |

Every user request opens a transaction, runs `SET LOCAL ROLE app_user` and sets `request.jwt.claims` from the server-verified session, so RLS policies using `auth.uid()` apply. Application code also checks authorization (primary control); RLS is the backstop.

The AI layer never holds `publisher` or `curator` credentials.

## Consequences
- Every query path needs the wrapper; a lint rule forbids importing the raw connection outside the DB package.
- Tests: as `app_user`, cross-household reads and private-health reads by another adult must return zero rows; `app_user` INSERT into validation records must fail.
- *To verify at scaffold time:* current Supabase guidance for using Drizzle with RLS.
