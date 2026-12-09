# Architecture — NourishFamily AI

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Related | [ADRs](../decisions/), [SAFETY_ENGINE.md](../safety/SAFETY_ENGINE.md), [THREAT_MODEL.md](../security/THREAT_MODEL.md), [DATA_PROVENANCE.md](../science/DATA_PROVENANCE.md) |

## 1. Principles

1. **AI proposes, deterministic engines calculate, safety rules validate, authorized people approve.**
2. **One publication gate.** Every customer-facing output (screens, chat, notifications, exports, shopping lists, scheduled jobs, API) reads only published, validated recommendations and rechecks them at delivery time.
3. **Fail closed.** A timeout, exception, invalid schema, unknown rule state or unavailable database results in BLOCK with a neutral explanation. There is never a less restrictive fallback.
4. **Unknown is never zero.** Missing nutrient or composition data is carried as missing, all the way to the UI.
5. **Versions everywhere.** Recipes, ingredients, rules, profiles, targets and prompts are immutable versions, and validation binds to exact versions.
6. **Least privilege.** Separate database roles for users, publisher, curators, worker and migrations (ADR-0003). The AI holds no credentials that can change rules, data, validations or publications.

## 2. System context

```
           ┌──────────────┐     HTTPS      ┌──────────────────────────────┐
 Adults ──▶│ PWA (Next.js)│──────────────▶│ apps/web (server)            │
 Guardians └──────────────┘               │  route handlers / actions    │
                                          │  authz + eligibility gate    │
 Curators/RD ─▶ Admin review UI ────────▶ │  publication service ────────┼──▶ Postgres (Supabase)
                                          │  AI tool host                │      RLS + roles
                                          └──────┬───────────────────────┘
                                                 │ enqueue (same txn)
                                          ┌──────▼───────────┐
                                          │ apps/worker      │──▶ Postgres queue (ADR-0005)
                                          │ deliveries,      │
                                          │ invalidation,    │
                                          │ imports, recalcs │
                                          └──────────────────┘
 External: Supabase Auth · AI provider (via adapter) · USDA FDC (admin-side import only, ADR-0004) · email/push provider (later)
```

## 3. Repository layout

```
apps/
  web/        Next.js App Router PWA + server (route handlers, server actions, admin UI)
  worker/     Background job runner (deliveries, invalidation, imports, recalculation)
packages/
  shared/            Zod schemas, branded IDs, units, Result types, reason codes
  database/          Drizzle schema, migrations, RLS policies, role-scoped clients, seed (synthetic only)
  auth/              Session verification, household/member authorization helpers
  validation/        Input/output schema validation helpers, digests of validation inputs
  safety-engine/     PURE: eligibility, ingredient-graph resolution, allergen/exclusion checks,
                     pediatric safeguards, adult energy bounds, plan validation → PASS/BLOCK/REVIEW_REQUIRED
  nutrition-engine/  PURE: nutrient roll-up per edible gram, yield/retention, missingness propagation
  metabolic-engine/  PURE: Mifflin-St Jeor, activity range, deficit bounds, trend evaluation
  portion-engine/    PURE: batch-fraction portions, adult optimization within bounds, child servings
  recipe-engine/     Recipe versions, review workflow, instruction templates with typed ingredient refs
  meal-planner/      Deterministic planner (fallback path) and candidate retrieval
  grocery-engine/    Aggregation, unit conversion, pantry offset, package rounding
  ai-orchestrator/   Provider adapters, typed tools, prompt versions, run tracking
  integrations/      Stub for MVP (USDA import client lives here, admin-only)
  ui/                Shared accessible components
```

Package boundaries (enforced by lint dependency rules, ADR-0002):
- The four engines (`safety-engine`, `nutrition-engine`, `metabolic-engine`, `portion-engine`) are pure: no I/O, no clock reads (time is passed in), and no imports from `database` or `ai-orchestrator`.
- `ai-orchestrator` can call typed tools only. It cannot import `database` write modules or the publication service.
- Only the publication service, which lives in server code and uses the `publisher` role, imports the publication writer.

## 4. Recommendation pipeline

This follows the pipeline in CLAUDE.md. Each arrow is a hard checkpoint; any failure produces BLOCK.

```
1 authenticated request (session verified server-side)
2 resolve household + intended diners (current profile versions)
3 ELIGIBILITY GATE (safety-engine)
     any diner allergy status ≠ NONE_REPORTED, screening incomplete/stale,
     or a medical exclusion applies to the requested feature ─▶ BLOCK, no candidates generated
4 retrieve approved recipe candidates (published recipe versions only, exclusions applied)
5 selection: ai-orchestrator picks recipe IDs + permitted portion options
          (or meal-planner deterministic path under the same gates)
6 strict schema validation of the selection (IDs must exist in the candidate set)
7 resolve ingredient graph (recursive, cycle detection, depth limit, unresolved nodes explicit)
8 deterministic checks: exclusions, allergen evidence (for future use), food-safety rules,
  nutrient data sufficiency, adult energy bounds, pediatric safeguards
9 portion calculation + final plan validation
10 transactional publication (publisher role): verify all bound versions are still current,
   write validation_record + recommendation_version atomically
11 render structured content from approved templates (no free text from AI)
12 delivery-time recheck on every read/send: revocation, eligibility, version currency
```

## 5. Data model overview

The full entity list is in CLAUDE.md. Groups:

| Group | Tables (abbreviated) | Notes |
|---|---|---|
| Identity & tenancy | users, households, memberships, member_profiles, consents | Household scope; role per membership |
| Private health | health_profiles, nutrition_goals, target_versions, weight_entries, activity_entries, wellness_checkins | Owner-adult only unless they share; RLS enforced |
| Safety profile | restrictions, safety_screenings (allergy status enum, specific allergen IDs, custom and ambiguous declarations) | Versioned; changes invalidate plans |
| Food data | food_items, food_nutrients, food_sources, unit_conversions, package_sizes | Pinned dataset releases (ADR-0004) |
| Ontology | allergens, allergen_aliases, allergen_relationships, ingredient_versions, ingredient_components, ingredient_allergen_evidence | Immutable versions, review status |
| Deferred (tables reserved, no ingestion in beta) | product_formulations, cross_contact_evidence | Founder decision AS-16 |
| Recipes | recipes, recipe_versions, ingredients, recipe_review_records, instruction templates | Only reviewed versions are candidates |
| Planning | meal_plans, planned_meals, member_portions, grocery_lists, grocery_items, pantry_items, household_tasks | |
| Safety & governance | safety_policy_versions, nutrition_rules, scientific_sources, validation_records, recommendation_versions, safety_events, incident_records, release_approvals | publisher/curator write only |
| Ops | ai_runs, audit_events, subscriptions, jobs | ai_runs holds no raw sensitive content |

Mutations through AI tools carry idempotency keys stored per household.

## 6. Authorization model

- **Household roles:** `owner`, `adult`, `guardian` (a capability on an adult), `helper`, plus `dependent` profiles that have no login.
- **Private health data:** readable only by the adult it belongs to; sharing is an explicit, versioned consent with scope (for example "share my portion size, not my weight").
- **Shared with household planning:** only derived planning constraints (exclusions, portion size), never diagnoses or history.
- **Enforcement:** application authorization checks first, RLS second (ADR-0003). Both are tested.

## 7. AI integration

- Provider-independent adapter interface: `complete(toolsSpec, messages, limits) → typed tool calls`.
- Tools listed in CLAUDE.md; every tool validates input and output with Zod, scopes identity server-side and never trusts IDs from the model without an ownership check.
- AI output never reaches users directly. It produces *proposals* that go through steps 6–12 of the pipeline. Chat responses are rendered from structured results; no streaming of unvalidated recipe text.
- `ai_runs` records model, prompt version, latency, token cost and outcome, without raw sensitive content.
- On AI failure (timeout, invalid JSON, malicious tool output), the request falls back to the deterministic planner only if the same gates pass; otherwise it is BLOCKed with a neutral message.

## 8. Background jobs

The Postgres queue is described in ADR-0005. Job types: `deliver_notification`, `invalidate_recommendations`, `cancel_queued_deliveries`, `recalculate_recipe_nutrients`, `import_fdc_release`, `export_member_data`, `delete_member_data`. Every delivery job re-runs the delivery-time gate.

## 9. Offline and caching

The PWA may cache published plans for reading but marks them "last checked <time>". It never presents cached content as current when offline beyond a short window, and it never caches unvalidated content. Server-side caches are keyed by recommendation version and invalidated by the same transaction that revokes it.

## 10. Observability

- Structured logs without health data or raw prompts.
- Metrics: gate outcomes by reason code, publication conflicts, job failures, AI latency/cost.
- Product analytics exclude all health and safety-profile fields (DATA_MAP).

## 11. Environments

`local` (Docker or Supabase CLI, synthetic data), `ci`, `staging` (synthetic data only). `production` is not provisioned; it needs explicit founder authorization and release gates.

## 12. Open items

- Choose and pin dependency versions at scaffold (Next.js, Drizzle, Supabase client, Zod, Vitest, Playwright, queue library). None assumed here.
- Hosting choice (AS-05).
- AI provider (AS-06).
