# 0002 — Core stack and modular monolith

**Status:** Proposed (2026-12-09). Package layout follows the founder's decision on A5 in [SPEC_REVIEW.md](../product/SPEC_REVIEW.md): keep the fourteen packages.

## Context
CLAUDE.md fixes the stack: strict TypeScript, pnpm monorepo, Next.js web/PWA, PostgreSQL, Drizzle, Supabase Auth, Zod, Vitest, Playwright; a modular monolith with background jobs and provider-independent AI adapters.

## Decision
- `apps/web` (Next.js App Router, PWA), `apps/worker` (job runner).
- Packages, as in CLAUDE.md: `ui`, `database`, `auth`, `nutrition-engine`, `metabolic-engine`, `portion-engine`, `meal-planner`, `recipe-engine`, `grocery-engine`, `safety-engine`, `ai-orchestrator`, `integrations`, `validation`, `shared`. Packages with no MVP code yet (for example `integrations`) start as stubs with a README stating their scope.
- `safety-engine` contains pure deterministic functions only: no I/O, no AI imports. The publication service lives server-side in `apps/web` and `apps/worker` and uses the `publisher` DB role (ADR-0003).
- `meal-planner` provides the deterministic fallback planner. `ai-orchestrator` selects approved recipe IDs and permitted portions; both feed the same validation and publication gate.
- Boundaries enforced by lint (dependency rules): `ai-orchestrator` cannot import `database` write modules or the publication service; nothing but the publication service imports the publication writer; engines (`nutrition-engine`, `metabolic-engine`, `portion-engine`, `safety-engine`) stay pure.
- Exact dependency versions are chosen at scaffold time after checking official docs, then pinned with a lockfile. No version is assumed in this document.

## Consequences
One deployable plus one worker keeps operations simple. Splitting packages later is cheap; merging them later is not.
