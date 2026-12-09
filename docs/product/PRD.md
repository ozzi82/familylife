# Product Requirements Document — NourishFamily AI (working name)

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Owner | Founder (product) |
| Last updated | 2026-12-09 |
| Review status | Not reviewed by clinician, dietitian, counsel or insurer |

## 1. Problem

Families with mixed needs (adults with different energy goals, children with their own appetites) end up planning several meals, re-doing grocery lists, and arguing about who does what. Calorie trackers make individuals log food; they do not remove the household's planning work and often encourage unhealthy patterns around food and weight.

## 2. Product vision

One shared meal per occasion for the whole household. Adults get individualized portions of that same meal. The app produces the weekly plan, grocery list and task assignments, and offers optional, gentle wellness support for consenting adults.

**Is not:** a calorie tracker, an allergy-management tool, a medical device, a diagnosis or treatment tool, a medical nutrition therapy provider, or an "AI nutritionist".

## 3. Target users (MVP)

| Persona | Description | MVP support |
|---|---|---|
| Household organizer | Adult who plans meals and shopping | Full |
| Partner adult | Second adult with own private profile and goals | Full; controls their own health data sharing |
| Child (parent-managed) | Minor whose preferences a guardian records | Preferences only; no weight/calorie features |
| Helper | Adult member (for example a grandparent or au pair) assigned shopping or cooking tasks | Task view. Children have no login in the MVP (AS-07) |

### Eligibility (binding MVP safety policy)
- Generally healthy households only, after completed safety screening.
- **No known or suspected food allergies among intended diners.** Unknown or ambiguous allergy status blocks automated recommendations.
- A declared allergy disables automatic meal recommendations, AI recipe suggestions and grocery substitutions on every surface, chat included. Manual organization of user-supplied recipes and lists remains available and is labeled unverified.
- No user or admin override.
- Adults who are pregnant, breastfeeding, at eating-disorder risk, underweight or have conditions needing clinical nutrition: no automatic deficit; refer to a qualified professional.

## 4. Goals and non-goals

### Goals (MVP)
1. A seven-day plan with one shared dinner per day, chosen from a professionally reviewed recipe library.
2. Individual adult portions within validated bounds; children get appetite-guided servings.
3. A reconciled grocery list (recipe amounts, yield, pantry, package rounding).
4. Household task ownership (shop, prep, cook, clean).
5. One-tap swap that atomically updates portions and the grocery list.
6. Optional adult check-ins (hunger, energy, satisfaction, weight) and approved, versioned target changes.

### Non-goals (MVP)
- Retailer checkout or ordering.
- Medical, wearable or EHR integrations.
- Allergy-aware automation of any kind.
- Novel AI-generated recipes or free-text cooking instructions.
- Native mobile apps (PWA first).
- Weight-loss features for minors.

## 5. Core user journeys

1. **Onboarding:** create household → invite adults → each adult completes own safety screen → guardian completes child screens → eligibility determined → preferences.
2. **Weekly planning:** system proposes a plan from approved recipe IDs → organizer reviews → swaps → approves → plan published through the safety gate.
3. **Shopping:** grocery list grouped by aisle, assigned to a member, checked off, pantry updated.
4. **Cooking mode:** batch quantities, adult serving amounts, step instructions rendered from approved templates.
5. **Progress (consenting adults only):** optional check-ins, trends after 3–4 weeks of adequate data, proposed modest changes requiring approval, pause anytime.
6. **Family:** members, roles, preferences, permissions, sharing controls.

## 6. Information architecture

Tabs: **Today, Plan, Shop, Progress, Family.**
Home answers: what we eat, what I need to do, what is missing.

## 7. Functional requirements (summary)

| ID | Requirement | Milestone |
|---|---|---|
| FR-1 | Supabase-based auth, households, memberships, roles | 1 |
| FR-2 | Private adult health profiles; adult controls sharing | 1 |
| FR-3 | Safety screening and eligibility gate, allergy status as UNKNOWN / NONE_REPORTED / KNOWN / SUSPECTED | 1 |
| FR-4 | Ingredient catalog with versioned provenance and allergen ontology | 2 |
| FR-5 | Deterministic safety engine and single publication gate | 2 |
| FR-6 | Reviewed recipe library workflow (versions, review records) | 3 |
| FR-7 | Nutrient engine (per 100 g, edible grams, yield, retention, missingness) | 3 |
| FR-8 | Metabolic engine (Mifflin-St Jeor, activity uncertainty, bounds) | 3 |
| FR-9 | Portion optimizer within approved bounds | 3 |
| FR-10 | Weekly planner, swap, leftovers | 4 |
| FR-11 | Grocery engine with reconciliation and package rounding | 4 |
| FR-12 | Household tasks and assignment | 4 |
| FR-12a | Adult check-ins, weight entries, trend evaluation and approved target updates (engines M3, Progress UI M4, AS-22) | 3–4 |
| FR-13 | Constrained AI tools and chat; AI never publishes directly | 5 |
| FR-14 | Audit, kill switches, revocation, incident tooling | 2–6 |
| FR-15 | Export and delete of personal data | 1–4 |

## 8. Non-functional requirements

- Mobile-first responsive PWA; WCAG 2.2 AA target; keyboard accessible.
- Imperial/metric units; localization-ready strings.
- Fail closed on any safety-path error.
- No health data in analytics or telemetry; no health-targeted ads.
- Server-side authorization with RLS as defense in depth.

## 9. UX principles

- Calories are hidden by default and shown only to consenting adults.
- No shame, streak penalties, competitive weight loss or moralizing food language.
- No child dieting metrics, body rankings or restrictive serving limits for minors.
- Users can pause weight loss and notifications.
- Contextual notices: verify labels, preparation and cross-contact; the app cannot determine allergy safety.

## 10. MVP acceptance tests

Paraphrased from CLAUDE.md (CLAUDE.md is authoritative); tracked in [TEST_MATRIX.md](../safety/TEST_MATRIX.md).
- Synthetic family (two adults at illustrative 2100 and 1600 kcal targets, two parent-managed children) receives a seven-day plan with one shared dinner per day, adult portions, recipes, grocery list and task ownership.
- Adult targets validated; nutrient calculations reconcile against fixtures; raw/cooked and batch allocations conserve quantities within tolerance.
- Swap updates portions and grocery list atomically; unaffected accepted meals preserved.
- Allergens, ambiguous ingredients, unknown nutrients, infeasible constraints produce blocks or uncertainty.
- Child deficit and medically excluded adult requests blocked.
- Noisy weight data does not trigger automatic cuts; approved changes are versioned.
- Cross-tenant and unauthorized spouse health access denied; export/delete tested.
- AI timeout, invalid JSON, malicious tool output and USDA outage handled safely.
- Mobile onboarding, weekly approval, shopping and cooking flows pass end-to-end tests.

## 11. Success metrics (proposed, private beta)

Planning time saved per week (self-reported), plan acceptance rate, swap rate, grocery list completion, retention at 4 and 8 weeks. **Not** weight lost. No health data in product analytics.

## 12. Open questions

See [ASSUMPTIONS.md](../ASSUMPTIONS.md).
