# Review of the original specification (CLAUDE.md, ChatGPT-generated)

| Field | Value |
|---|---|
| Reviewer | Claude Code (engineering review, not a clinical, legal or insurance review) |
| Date | 2026-12-09 |
| Subject | `CLAUDE.md` as supplied by the founder |
| Status | Recommendations proposed; items marked **DECISION** need the founder's call |

## Overall verdict

The spec's safety architecture is sound: AI proposes, deterministic engines calculate, a single fail-closed publication gate validates, people approve. The allergy exclusion policy, the "unknown is never zero" rule and the minors policy are all good, conservative choices, and I recommend keeping them as written.

Its main weaknesses are **scope and sequencing**, not safety. As written, a solo founder would spend most of the first year building infrastructure for features that are disabled at launch (allergy automation) or that carry the most clinical and regulatory risk (adult weight loss). That happens before a single family can test whether the core idea of one shared meal, individual portions and less planning work actually saves them time. There are also a few technical gaps and contradictions that would cause rework if not settled now.

---

## A. Scope and sequencing

### A1. Separate "family meal planning" from "adult weight management" — **DECISION**
The core value (one shared dinner, a grocery list, tasks, swap) is low-risk and needs none of the metabolic engine, weight entries, target updates or deficit logic. Weight management is what triggers most of the clinical review, eligibility screening for pregnancy and eating disorders, FTC health-claims exposure and insurance questions.

**Recommendation:** Phase 1 (private beta) ships household planning with **maintenance-level** adult portions. Each adult can set a portion size (smaller, standard or larger) or a maintenance estimate. Phase 2 adds the optional weight-goal module (deficit, check-ins, trend review) once a registered dietitian has reviewed the rules. The data model reserves room for it from day one, so nothing has to be redone.

*Trade-off:* the spec's acceptance test with 2100 and 1600 kcal targets still works as illustrative maintenance targets. Deficit-specific tests move to Phase 2.

### A2. Dinner-only plans vs daily targets — gap in the spec
The MVP plans **one shared dinner per day**, but adult targets are **daily**. The spec never says how a dinner portion relates to a daily target.

**Recommendation:** Each adult gets a configurable "dinner share" of their daily energy, with a default proposed range such as 30–40%. That range is a rule entry and must be reviewed. The app never claims a dinner plan meets daily nutrient needs.

### A3. Recipe library size: 200–300 professionally reviewed recipes
That is a real cost: dietitian review time, nutrient computation and recipe licensing. It is not needed to learn whether families use the product.

**Recommendation:** Aim for 40–60 reviewed recipes for the private beta, which covers seven-day plans with variety across several weeks. Grow to 200–300 before commercial launch. Until reviews are done, use synthetic fixtures, as the spec already says.

### A4. Allergy infrastructure is built now but disabled at launch
The spec asks for the full allergen ontology, product formulations, cross-contact evidence and recall monitoring now, although allergy automation stays off until a separate approval.

**Recommendation:** Split it:
- **Build now** (needed regardless): the eligibility gate (allergy status UNKNOWN, NONE_REPORTED, KNOWN or SUSPECTED blocks automation), the single publication gate, the recursive ingredient graph resolver (also used for exclusions like vegetarian or "no mushrooms", and for nutrient roll-up), the nine US major allergen IDs, evidence-state types, and the adversarial tests that prove allergy-ineligible households can never reach automated planning.
- **Defer** until allergy support is approved: product formulations, cross-contact evidence ingestion, manufacturer-data staleness, recall feeds and specific-species mappings at scale.

The schema reserves these tables, so deferring them costs no redesign. This roughly halves Milestone 2.

### A5. Fourteen packages on day one
`ui, database, auth, nutrition-engine, metabolic-engine, portion-engine, meal-planner, recipe-engine, grocery-engine, safety-engine, ai-orchestrator, integrations, validation, shared` is premature for one developer. Every package adds build config, versioning friction and circular-dependency risk.

**Recommendation:** Start with seven packages:

| Package | Contains |
|---|---|
| `shared` | Zod schemas, types, units, result types |
| `database` | Drizzle schema, migrations, RLS policies, seed |
| `safety-engine` | Pure rules, eligibility, validation, publication contract. **Stays separate, as the spec requires.** |
| `nutrition` | Nutrient, metabolic and portion calculations (pure functions) |
| `planning` | Recipes, meal planner, grocery, tasks |
| `ai` | Provider adapters, typed tools, orchestration |
| `ui` | Shared components |

Split packages later when a boundary proves itself. Lint rules enforce module boundaries; in particular nothing except the publication service may import the publication writer, and `ai` may not import `database` write paths.

### A6. Make the deterministic planner the primary path
The spec treats a deterministic planner as the fallback when AI is unavailable. But AI only selects approved recipe IDs and permitted portions, and a constraint solver plus scoring does that better, more cheaply and testably.

**Recommendation:** The deterministic planner is the primary engine. AI is used where language matters: capturing preferences in natural language, explaining plans, chat requests such as "something quicker on Thursday" turned into typed tool calls, and summarizing check-ins. This lowers cost, removes AI from the safety-critical path and makes Milestone 4 independent of Milestone 5.

---

## B. Technical gaps and corrections

### B1. Supabase Auth, Drizzle and RLS do not combine automatically
Supabase RLS works through PostgREST with the user's JWT. Drizzle normally connects with a privileged role that **bypasses RLS**, so "RLS as defense in depth" silently does nothing unless it is wired deliberately.

**Recommendation (ADR-0003):** All user-scoped queries run in a transaction that does `SET LOCAL ROLE app_user` and sets `request.jwt.claims` from the verified session. RLS policies key on `auth.uid()` and membership. A separate `publisher` role is the only role with INSERT on published recommendations and validation records. Migrations run as an owner role never used at runtime. Tests assert that a raw query as `app_user` cannot read another household.

### B2. USDA FoodData Central: import in bulk, don't call the live API at runtime
The spec plans runtime API calls with caching and 429 handling. FDC publishes full downloadable datasets (Foundation Foods, SR Legacy, FNDDS, Branded) in the public domain.

**Recommendation (ADR-0004):** Import pinned dataset releases into our own tables with release version and import date. The API is used only for admin-side lookup of foods not yet imported, and nothing at plan time depends on USDA being up. This gives exact, versioned provenance, which the validation records need anyway, and removes a whole class of outage handling. *To verify:* current dataset release names and licence statement on fdc.nal.usda.gov before import.

### B3. Background jobs
"Background jobs" is unspecified. **Recommendation (ADR-0005):** a Postgres-backed queue (for example pg-boss, version to be checked) in `apps/worker`. That means no Redis or extra infrastructure, jobs are transactional with the data, and invalidation jobs (cancel queued deliveries, revoke cached plans) can be enqueued in the same transaction as the change that triggers them.

### B4. Mixed-dish portions need a practical serving unit
"Allocate by served mass" assumes someone weighs the cooked batch. Most families won't.

**Recommendation:** Express portions as **a fraction of the batch** ("1/6 of the pan", "1¼ cups") with estimated grams derived from reviewed yield factors. Allow an optional "I weighed the pot" input that tightens the estimate. Nutrient displays carry an uncertainty marker when based on estimated yield.

### B5. Grocery package rounding needs data the spec doesn't source
USDA doesn't provide retail package sizes. **Recommendation:** add a curated `package_sizes` table: generic sizes per ingredient, editable by admins with provenance, and clearly labelled as typical sizes. No retailer integration in the MVP, as the spec says.

### B6. Mifflin-St Jeor's sex coefficient
The equation needs a binary coefficient. **Recommendation:** ask for the "sex used for energy estimate" as its own optional field, separate from gender identity, with a short explanation of why it's asked and an option to choose either equation. This field is private health data. It only matters in Phase 2 if A1 is accepted; for maintenance estimates it is still used but can be skipped in favour of a manual target.

### B7. Recipe copyright
Ingredient lists are generally not copyrightable, but instructions and descriptions can be. **Recommendation:** write our own instruction templates (the spec already requires template-rendered instructions) or license recipes in writing. Do not scrape. This goes on counsel's review list.

---

## C. Legal, privacy and launch

### C1. The GitHub repo is public
The threat model, safety design and release-gate status would be public. That isn't catastrophic, since security shouldn't depend on secrecy, but it exposes unreviewed health-claim language and legal-gate status. **Recommendation:** make the repo private until counsel review.

### C2. Name the state laws specifically
"State consumer health privacy laws" should list at least Washington's My Health My Data Act, Nevada SB 370 and Connecticut's consumer health data amendments as review items. Treat any weight, check-in or screening data as consumer health data by default. *To verify by counsel: current list and applicability.*

### C3. COPPA nuance
Children do not get accounts. Parents enter their preferences. Counsel should still confirm whether COPPA obligations attach, and children's data stays minimal: first name or nickname, age band rather than birth date, and preferences only.

### C4. The long pole is external review, not code
A registered dietitian, a pediatric reviewer, counsel and an insurance broker each take weeks to months. **Recommendation:** start sourcing a registered dietitian and counsel during Milestone 1, not Milestone 6.

---

## D. Kept as written (agreed)

- AI proposes, deterministic engines calculate, safety rules validate, people approve.
- Fail closed everywhere; no less-restrictive fallback.
- Allergy-ineligible households get no automated recommendations, with no override.
- Allergy status as four states, never a boolean; a general "nut allergy" stays unresolved.
- Unknown nutrients are never treated as zero.
- Minors: no weight loss, calorie budgets or body metrics.
- Validation bound to exact versions, atomic publication, recheck at delivery.
- Calories hidden by default; no shame mechanics.
- No retailer checkout or medical integrations in the MVP.
- Every rule carries source, version, population, reviewer and effective date; unreviewed rules don't ship.

## E. Decisions (founder, 2026-12-09)

| # | Decision | Recommendation | Founder decision |
|---|---|---|---|
| A1 | Defer adult weight-loss features to Phase 2? | Yes | **No. Weight loss stays in the MVP**, as the original spec says. Deficit rules still need dietitian review before any public user sees them. |
| A3 | 40–60 reviewed recipes for beta instead of 200–300? | Yes | **Accepted.** 40–60 for the beta; 200–300 before commercial launch. |
| A4 | Defer formulation, cross-contact and recall infrastructure? | Yes; keep gates and tests | **Accepted.** |
| A5 | Seven packages instead of fourteen? | Yes | **No. Keep the fourteen packages** as written. |
| A6 | Deterministic planner primary, AI as a language layer? | Yes | **No. As written:** AI selects approved recipe IDs and permitted portions, with a deterministic fallback under the same gates. |
| C1 | Make repo private? | Yes | **Accepted.** The founder changes the visibility. |

Items in section B (B1–B7) and C2–C4 are engineering or review recommendations without founder objection; they are recorded as Proposed ADRs and assumptions.

Because A1 stays in the MVP, A2 (dinner share of daily energy) and B6 (sex coefficient field) are now MVP requirements, not Phase 2.
