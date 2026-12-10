# Implementation backlog

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Review status | Proposed by engineering; not yet accepted by the founder. Nothing is implemented. |
| Related | [TEST_MATRIX.md](safety/TEST_MATRIX.md), [HAZARD_REGISTER.md](safety/HAZARD_REGISTER.md), [RELEASE_GATES.md](safety/RELEASE_GATES.md), [SAFETY_ENGINE.md](safety/SAFETY_ENGINE.md), [ARCHITECTURE.md](architecture/ARCHITECTURE.md), [ASSUMPTIONS.md](ASSUMPTIONS.md) |

Milestone 0 is the set of design documents in `docs/`. This backlog covers Milestones 1–6 as defined in CLAUDE.md.

## How to read it

- Items are small vertical slices. Each has one acceptance criterion, the tests that must pass (IDs from TEST_MATRIX) and the hazards it addresses (IDs from HAZARD_REGISTER).
- An item is done when its acceptance criterion holds, its listed tests pass in CI, lint and typecheck pass, and the relevant documents are updated. A test is never suppressed to finish an item.
- A test listed on several items is first made to pass by the earliest item and must keep passing.
- All work uses synthetic data. Rule values that are TBD are supplied as labelled test fixtures only (AS-23).
- Items marked **[safety-critical]** need independent human review before merge (RELEASE_GATES U4, AS-24).
- Order within a milestone is the proposed order of work.

## External reviews to start now

These take weeks to months and block releases, not code (SPEC_REVIEW C4). Start them during Milestone 1. None is started. Engaging anyone who charges a fee needs the founder's authorization.

| ID | Action | Why now | Needed for | Owner | Status |
|---|---|---|---|---|---|
| X-01 | Source and engage a registered dietitian. Send RULES.md, HAZARD_REGISTER.md and the recipe review plan. Ask first for the values marked "TBD — RD review" and for the recipe review workload for 40–60 recipes | Every deficit rule, the energy floor and all recipes depend on this review; no deficit feature can be enabled without it | RA-01; Stage 2 | Founder | Not started |
| X-02 | Engage counsel. Send DATA_MAP.md (§7 questions), the claims list, INCIDENT_RESPONSE.md, and the recipe-sourcing question (AS-10). Ask which laws apply, what a private beta needs, and about the legal entity and work authorization | Privacy design, consent wording, retention and beta terms depend on the answers | RA-05, RA-08, RA-09; Stage 2 | Founder | Not started |
| X-03 | Contact an insurance broker. Ask for written advice on coverage for AI or software nutrition errors causing bodily injury, allergy claims, minors, third-party data errors, defence costs and exclusions, and whether a private beta can run before a policy is in place | Ordinary technology E&O may exclude bodily injury; underwriting can take long | RA-07; Stage 2 and 3 | Founder | Not started |
| X-04 | Identify an allergy specialist to review the exclusion policy, screening wording and emergency guidance | The exclusion policy and emergency wording are needed for the beta even though allergy automation is off | RA-02; Stage 2 | Founder | Not started |
| X-05 | Identify a pediatric reviewer for minors safeguards, child serving guidance and supported age bands | Decides which child age bands the beta can support (AS-19) | RA-03; Stage 2 | Founder | Not started |
| X-06 | Identify an independent security reviewer for ADR-0003, the publication design and the threat model; this person can also act as second reviewer for safety-critical changes | The founder cannot independently review their own safety-critical changes (AS-24) | RA-06; M2-G7; Stage 2 | Founder | Not started |
| X-07 | Identify a clinician for adult exclusion criteria and eating-disorder risk handling (may be arranged through the RD) | Screening questions are built in Milestone 1 | RA-04; Stage 2 | Founder | Not started |
| X-08 | Make the repository private (AS-11) | Decided 2026-12-09; not yet confirmed as done | — | Founder | Not confirmed |

## Milestone 1 — scaffolding, authentication, household privacy and eligibility

### Scaffolding

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M1-01 | Select dependency versions after checking official documentation (Node, pnpm, TypeScript, Next.js, Drizzle, Supabase client and CLI, Zod, Vitest, Playwright, queue library, lint tooling); record in a new ADR | ADR lists each dependency, the version chosen, the documentation page checked and the date; nothing is assumed from memory | — | H-029 |
| M1-02 | pnpm workspace with strict TypeScript, shared config, lint and format | `pnpm install`, `pnpm lint` and `pnpm typecheck` succeed on an empty workspace with strict mode on | — | — |
| M1-03 | Create the 14 packages as stubs (`ui`, `database`, `auth`, `nutrition-engine`, `metabolic-engine`, `portion-engine`, `meal-planner`, `recipe-engine`, `grocery-engine`, `safety-engine`, `ai-orchestrator`, `integrations`, `validation`, `shared`), each with a README stating its scope and one trivial tested export | All 14 build and their placeholder tests pass | — | — |
| M1-04 | Module-boundary lint rules (ADR-0002): engines are pure; `ai-orchestrator` cannot import database write modules or the publication service; raw connection only inside `database` **[safety-critical]** | A deliberate violation in a test branch fails CI | T-SEC-012 | H-027, H-028 |
| M1-05 | `apps/web` Next.js App Router skeleton with the five tabs (Today, Plan, Shop, Progress, Family) as empty pages and a visible "demo — synthetic data" marker | App builds and a Playwright smoke test opens each tab on a mobile viewport | — | H-034 |
| M1-06 | `apps/worker` skeleton with the Postgres queue (ADR-0005) and one no-op job | A job enqueued in a transaction runs once; a rolled-back transaction enqueues nothing | — | H-023 |
| M1-07 | Drizzle schema and migration pipeline against local Postgres (Supabase CLI or Docker) | `pnpm db:migrate` creates the schema from scratch; integration tests run against it | — | — |
| M1-08 | Database roles `owner`, `app_user`, `publisher`, `curator`, `worker` per ADR-0003; role-scoped clients; request wrapper doing `SET LOCAL ROLE app_user` with JWT claims; verify current Supabase guidance first **[safety-critical]** | Runtime configuration holds no owner credential; a query outside the wrapper is impossible by lint | T-SEC-024, T-SEC-012 | H-029, H-037 |
| M1-09 | CI pipeline: lint, typecheck, unit, integration (with Postgres), end-to-end; frozen lockfile; dependency scanning; secret scanning | CI runs all stages on every pull request and fails on any failure | T-SEC-014, T-SEC-015 | H-029 |
| M1-10 | `.env.example` with every variable named and no secret values; server-only access to secrets | Secret scan passes; client bundle check finds no server variable | T-SEC-015 | H-029 |
| M1-11 | Structured logging and analytics event schema with allowlisted fields; canary-based scrub test **[safety-critical]** | Canary values planted in health fields appear in no log line or analytics event | T-SEC-016, T-PRV-005 | H-039 |
| M1-12 | Claims lint for prohibited wording in strings and templates | A string containing a prohibited claim fails CI | T-UX-001 | H-034 |

### Authentication and households

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M1-13 | Sign-up, sign-in and sign-out with Supabase Auth; server-side session verification | A forged or expired token is rejected; sessions end on password change | T-SEC-007 | H-029 |
| M1-14 | Optional MFA; rate limits on sign-in and invitations; CSRF defence on state-changing routes | Limits return a neutral error; cross-site requests are rejected | T-SEC-007, T-SEC-008, T-SEC-017 | H-029, H-011 |
| M1-15 | Households and memberships with roles (`owner`, `adult`, `helper`, guardian capability); RLS policies on every tenant table **[safety-critical]** | A raw `app_user` query for another household returns zero rows for every tenant table | T-SEC-004, T-ACC-017 | H-029 |
| M1-16 | Invitations: single-use, expiring, bound to the invited address | A reused, expired or altered invitation is rejected and cannot raise a role | T-SEC-018 | H-029 |
| M1-17 | Adult member profiles and preferences | An adult edits their own profile; another member cannot | T-SEC-003 | H-029 |
| M1-18 | Dependent child profiles: nickname, age band, preferences only | The schema rejects birth date, weight, height and health notes | T-PRV-002 | H-018, H-029 |
| M1-19 | Append-only audit events for sign-in, profile, membership and consent changes **[safety-critical]** | `UPDATE` and `DELETE` on audit tables fail for runtime roles | T-SEC-019 | H-037 |
| M1-20 | IDOR sweep harness that enumerates routes and server actions and calls each with foreign IDs | The sweep covers every registered route and all calls are denied | T-SEC-003 | H-029, H-011 |

### Private health data and consent

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M1-21 | Versioned consents and notices | A feature needing a consent refuses without the current version; withdrawal stops it | T-PRV-001 | H-029 |
| M1-22 | Private health profile (height, age, optional "sex used for energy estimate", activity level) with owner-only RLS **[safety-critical]** | The partner and the household owner get zero rows, at application and RLS layers | T-ACC-018, T-SEC-005 | H-029 |
| M1-23 | Scoped sharing consent (for example portion size without weight) | Sharing exposes only its scope; revoking takes effect immediately | T-PRV-003, T-SEC-005 | H-029 |

### Safety screening and eligibility

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M1-24 | Safety screening data model: four-state allergy status with no default, allergen IDs, custom allergens, ambiguous declarations and medical-restriction categories stored separately; versioned profiles **[safety-critical]** | A diner with no screening row reads as `UNKNOWN`; "nut allergy" is stored as an ambiguous declaration | T-SAF-030, T-SAF-042 | H-001, H-002, H-040 |
| M1-25 | Screening flows: each adult confirms their own; a guardian confirms a dependent's; edits need confirmation and create a new version with an audit event **[safety-critical]** | Another member cannot complete or edit someone's screening | T-SAF-015, T-SEC-003, T-SEC-017 | H-011, H-009 |
| M1-26 | `evaluateEligibility` in `safety-engine` (pure) with the reason codes in SAFETY_ENGINE §5 **[safety-critical]** | Only an all-`NONE_REPORTED`, complete, current, non-conflicting diner set passes; every other case blocks with its code | T-SAF-030, T-SAF-031, T-SAF-042 | H-001, H-009, H-040 |
| M1-27 | Eligibility state on the Family and Plan tabs with neutral messages; the specific reason shown only to the person concerned **[safety-critical]** | A partner sees "planning is paused" without the reason | T-SEC-025 | H-029 |
| M1-28 | Adult exclusion screening for the deficit feature (pregnancy, breastfeeding, eating-disorder risk, underweight, condition needing clinical nutrition) stored in the private health profile; questions are placeholders pending clinical review | An unanswered or positive item is recorded and readable only by that adult | T-ACC-018, T-SEC-005 | H-020 |

### Seed, export, delete and onboarding

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M1-29 | Synthetic seed household: two adults and two parent-managed children, all `NONE_REPORTED`, plus seed households for each blocked state | `pnpm db:seed` creates them; all data is marked synthetic | T-SAF-030 | H-001 |
| M1-30 | Export of a member's own data as a background job | The file contains the member's data and nothing private to others | T-ACC-019 | H-029 |
| M1-31 | Delete of a member's data and of a household, as background jobs, with audit | Deleted data is gone from primary tables; the deletion log is written | T-ACC-020 | H-029 |
| M1-32 | Mobile onboarding flow end to end: create household, invite adult, both adults screen, guardian screens children, eligibility shown | The Playwright flow passes on a mobile viewport | T-ACC-025 | H-001, H-009 |

## Milestone 2 — ingredient catalog, deterministic safety engine and publication gate

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M2-01 | Shared types: `AllergyStatus`, `EvidenceState`, `ValidationResult`, reason-code catalogue, branded IDs | Types compile; an unknown reason code or outcome is treated as `BLOCK` | T-SAF-033 | H-033 |
| M2-02 | Units library and `unit_conversions`; cross-dimension conversion needs a reviewed density | Round-trip property tests pass; an unsupported conversion is rejected | T-NUT-003 | H-013 |
| M2-03 | Verify USDA dataset names, release, licence statement and API terms at the primary source; record in `food_sources` (ADR-0004, AS-12) | A source record exists with `verified_by` and date; if verification fails, import does not proceed | — | H-035 |
| M2-04 | FDC bulk import of a pinned release into `food_items`, `food_nutrients`, `food_sources` with checksum, basis, quality and missingness; quarantine for malformed rows | A re-run is idempotent; a checksum mismatch aborts; missing values are stored as missing, not zero | T-SEC-009 | H-012, H-035 |
| M2-05 | Admin-side FDC API lookup with 429 and outage handling; no plan-time dependency on USDA | With the API unreachable, planning paths are unaffected and the admin lookup fails with a clear error | T-ACC-024 | H-033 |
| M2-06 | Allergen tables: `allergens` seeded with the nine US major allergen IDs, `allergen_aliases`, `allergen_relationships` **[safety-critical]** | The nine IDs exist; peanut and tree nuts are distinct with no implied relationship | T-SAF-003 | H-002, H-005 |
| M2-07 | `ingredient_versions` and `ingredient_components`: immutable versions, review status, provenance **[safety-critical]** | An edit creates a new version; an approved version cannot be changed in place | T-SAF-010 | H-005, H-004 |
| M2-08 | `ingredient_allergen_evidence` with evidence state and basis; reserve empty `product_formulations` and `cross_contact_evidence` tables (AS-16) **[safety-critical]** | Reserved tables exist with no ingestion path; missing evidence reads as `UNKNOWN` | T-SAF-012, T-SAF-013 | H-007 |
| M2-09 | Ingredient-graph resolver with cycle detection, depth and node limits, explicit unresolved nodes **[safety-critical]** | Property tests on generated graphs always terminate and block on malformed input | T-SAF-010, T-SAF-011 | H-006 |
| M2-10 | Exclusion check through the graph **[safety-critical]** | A nested excluded ingredient blocks; an unresolved node blocks | T-SAF-047 | H-004, H-006 |
| M2-11 | Allergen check (engine layer) with synthetic fixture mappings for the CLAUDE.md scenarios **[safety-critical]** | Each scenario returns `BLOCK` with the stated reason code | T-SAF-001, T-SAF-002, T-SAF-003, T-SAF-004, T-SAF-005, T-SAF-006, T-SAF-007, T-SAF-008 | H-001, H-002, H-005 |
| M2-12 | Unknown-composition handling for generic compounds; every component checked, including optional ones **[safety-critical]** | A generic dressing with no reviewed components blocks for every household | T-SAF-009, T-SAF-041, T-ACC-009 | H-004, H-003 |
| M2-13 | Rule registry tables (`scientific_sources`, `nutrition_rules`, `safety_policy_versions`) loaded from RULES.md content; rule-status check with production and non-production modes **[safety-critical]** | In production mode a draft rule blocks its dependent check | T-SAF-039 | H-035 |
| M2-14 | `validatePlan`, result combination and input digest **[safety-critical]** | The digest is deterministic and changes with any bound input; an empty check list blocks | T-SAF-033 | H-023, H-028 |
| M2-15 | Publication service with the `publisher` role: currency check, atomic insert of validation record and recommendation version, idempotency **[safety-critical]** | A stale validation or a non-`PASS` result publishes nothing; inserts by other roles fail | T-SAF-034, T-SEC-006 | H-023, H-028 |
| M2-16 | Concurrency handling for profile changes during publication **[safety-critical]** | Interleaved-transaction test publishes nothing when a profile changes | T-SAF-021 | H-024 |
| M2-17 | Invalidation triggers and jobs in the changing transaction; diner-set changes and reconfirmation **[safety-critical]** | Each trigger in SAFETY_ENGINE §9 invalidates affected recommendations; a rollback invalidates nothing | T-SAF-036, T-SAF-020, T-SAF-048 | H-023, H-009 |
| M2-18 | Delivery-time recheck used by a single read path for recommendations **[safety-critical]** | A revoked or superseded recommendation is not returned by any plan endpoint | T-SAF-035, T-SAF-017 | H-023, H-027 |
| M2-19 | Fail-closed wrapper with timeouts and fault injection **[safety-critical]** | Each injected fault gives `BLOCK` with a neutral message and no fallback content | T-SAF-024 | H-033 |
| M2-20 | Kill switches stored in the database and read by the gate **[safety-critical]** | Each switch blocks its surface; unreadable state blocks; no state bypasses a check | T-SAF-037, T-OPS-001 | H-036 |
| M2-21 | Revocation of ingredient and recipe versions; affected-household lookup; queued-delivery cancellation **[safety-critical]** | The lookup returns exactly the seeded affected households; queued jobs are cancelled | T-OPS-002, T-OPS-003 | H-036 |
| M2-22 | Curator review workflow with a different approver and audit; `safety_events` and `incident_records` tables **[safety-critical]** | A curator cannot approve their own change; every write is audited | T-SEC-013, T-SEC-019 | H-037, H-035 |
| M2-23 | Pipeline-layer block for ineligible households: candidate retrieval is never called **[safety-critical]** | With a spy on candidate retrieval, an ineligible household triggers zero calls on every entry point | T-SAF-029, T-ACC-008 | H-001 |
| M2-24 | Evidence reproduction from an audit record | Re-running validation from the record gives the same result | T-OPS-007 | H-036, H-028 |
| M2-25 | CI path triggers so that changes to rules, recipes, mappings and AI configuration run the safety suite | A change to a rule file alone triggers the suite | T-OPS-008 | H-035 |

## Milestone 3 — reviewed recipe workflow, nutrient, metabolic and portion engines

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M3-01 | `recipes`, `recipe_versions`, recipe ingredients and `recipe_review_records`; only approved versions are candidates | A draft or revoked recipe version never appears in candidate retrieval | T-SAF-039 | H-035 |
| M3-02 | Instruction templates with typed ingredient references and a renderer; instruction check in the safety engine **[safety-critical]** | A template referencing an unlisted ingredient, or with free food prose, is rejected at review and at validation | T-SAF-014 | H-003, H-025 |
| M3-03 | Recipe review UI for curators and the RD: nutrients, ingredient graph, template preview, approve or request changes | A review record with reviewer and date is stored on approval | T-SEC-013 | H-035 |
| M3-04 | Recipe import path with validation, quarantine and mandatory review | A malformed or script-bearing import is rejected; nothing imported is approved automatically | T-SEC-009 | H-025, H-035 |
| M3-05 | Synthetic fixture recipes, labelled as fixtures and rejected in production mode | Fixtures cover the seven-day plan and the adversarial scenarios | T-SAF-039 | H-035 |
| M3-06 | `nutrition-engine`: nutrient roll-up per edible gram with missingness propagation and quality flags | Fixtures reconcile within tolerance; a missing contributor marks the total incomplete | T-NUT-001, T-NUT-002, T-ACC-003, T-ACC-010 | H-012, H-013 |
| M3-07 | Raw and cooked basis handling with reviewed yield and retention factors | A basis mismatch without a yield factor is rejected; conversions conserve within tolerance | T-NUT-004, T-ACC-004 | H-014 |
| M3-08 | Nutrient reference tables with RDA, AI and UL kept distinct (import only after the source is obtained and verified) | A UL is never used as a goal; a missing reference shows as missing | T-NUT-013 | H-012, H-022 |
| M3-09 | `portion-engine`: batch-fraction portions with estimated grams and a conservation check (ADR-0006) | Fractions plus leftovers equal one within tolerance for generated diner sets | T-NUT-005, T-ACC-005 | H-015 |
| M3-10 | `metabolic-engine`: Mifflin-St Jeor with explicit coefficient choice; maintenance estimate with activity uncertainty | Results match hand-computed fixtures; no estimate without a coefficient choice; output is flagged as an estimate | T-NUT-006, T-NUT-014 | H-017 |
| M3-11 | Deficit range and energy floor, read from the rule tables; blocked in production while the rules are draft **[safety-critical]** | With fixture parameters, out-of-range deficits and below-floor targets block; with draft rules in production mode, all deficits block | T-NUT-007, T-SAF-026 | H-016 |
| M3-12 | Adult exclusion enforcement for the deficit feature with referral message **[safety-critical]** | Each exclusion item, and an unanswered item, disables the deficit | T-SAF-038, T-ACC-014 | H-020 |
| M3-13 | `nutrition_goals` and `target_versions` with proposal and approval flow | No target changes without the adult's approval; every change is a new version with rule versions | T-NUT-009, T-ACC-016, T-ACC-002 | H-016, H-021 |
| M3-14 | Dinner share per adult inside the approved range | The dinner aim equals target × share; no output claims daily adequacy | T-NUT-010 | H-022 |
| M3-15 | Adult portion optimizer inside approved bounds; children are never optimization targets | Portions stay in bounds; child servings are unchanged by adult aims; infeasible cases return a conflict | T-NUT-015 | H-016, H-018 |
| M3-16 | Child servings as appetite-guided text; pediatric safeguards check **[safety-critical]** | No numeric energy figure or limit for a minor; child deficit requests block | T-NUT-016, T-SAF-025, T-ACC-013 | H-018 |
| M3-17 | Age-suitability flags on recipes and the supported age-band restriction (AS-19) **[safety-critical]** | A flagged recipe is not offered to a diner set with that age band; unsupported bands block | T-SAF-049 | H-038 |
| M3-18 | Trend evaluation with data adequacy; no automatic cuts | Noisy or inadequate data gives no proposal; nothing is applied automatically | T-NUT-008, T-ACC-015 | H-021 |
| M3-19 | Transition-to-maintenance proposal | When the fixture trigger is met, maintenance is proposed and needs approval | T-NUT-012 | H-016 |
| M3-20 | Food-safety check skeleton tied to rule rows; template step requirement **[safety-critical]** | A recipe with a category needing a rule cannot pass without the rule and the step | T-SAF-043 | H-030, H-031 |
| M3-21 | Recalculation job when an ingredient version changes | Dependent recipe versions are flagged and their recommendations invalidated | T-SAF-036 | H-023 |
| M3-22 | Curated `package_sizes` table with provenance, labelled "typical" (AS-09) | Sizes carry a source and are editable only through the curator path | — | H-013 |

## Milestone 4 — weekly planning, grocery, tasks and delivery surfaces

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M4-01 | Candidate retrieval: approved recipe versions only, exclusions applied, called only after the eligibility gate passes | Ineligible households cause zero retrieval calls | T-SAF-029 | H-001 |
| M4-02 | Deterministic planner in `meal-planner` (the fallback path) with hard and soft constraints | A seven-day plan is produced for the seed household; hard constraints are never relaxed | T-SAF-045, T-SAF-046, T-ACC-011 | H-033, H-027 |
| M4-03 | Weekly plan review and approval; publication through the gate | An approved plan is published with a validation record; an unapproved one is not visible as a plan | T-ACC-026 | H-027 |
| M4-04 | Swap dinner: atomic update of portions and grocery list; unaffected accepted meals preserved | A failure in any part leaves the previous plan intact | T-ACC-006, T-ACC-007 | H-015, H-023 |
| M4-05 | Leftover planning, enabled only for recipes with an approved storage rule | A recipe without a storage rule is not planned as leftovers | T-SAF-043 | H-031 |
| M4-06 | `grocery-engine`: aggregation, unit conversion, yield, pantry offset, package rounding; shopping and edible quantities kept separate | Totals reconcile against fixtures | T-NUT-011 | H-013, H-015 |
| M4-07 | Shop tab: list by aisle, assignment, check-off, pantry update | The shopping flow passes end to end | T-ACC-027 | H-008 |
| M4-08 | Grocery substitution from approved ingredient versions with recalculation and revalidation; off for ineligible households **[safety-critical]** | A substitution republishes through the gate or is refused; none is offered to an ineligible household | T-SAF-019 | H-008 |
| M4-09 | Household tasks and assignment (shop, prep, cook, clean) | Tasks are assigned and visible to the assignee | T-ACC-001 | — |
| M4-10 | Cooking mode: batch quantities, adult servings, template-rendered steps, contextual notices | The cooking flow passes end to end; steps come only from templates | T-ACC-028, T-UX-005 | H-003, H-030 |
| M4-11 | Today tab: what we eat, what I need to do, what is missing | Content is read through the delivery gate only | T-SAF-017 | H-027 |
| M4-12 | Progress tab for consenting adults: optional check-ins and weight entries, trend view, proposals needing approval, pause control; calories hidden by default | Only the adult sees their data; pausing stops proposals and deliveries at once | T-PRV-004, T-UX-003, T-UX-002 | H-019, H-016 |
| M4-13 | Notifications and scheduled deliveries through the worker with delivery-time recheck **[safety-critical]** | A queued delivery for a revoked or changed plan sends nothing | T-SAF-023, T-OPS-003 | H-023, H-027 |
| M4-14 | PWA caching of published plans with "last checked" and the offline window **[safety-critical]** | After the window, a cached plan is not presented as current | T-SAF-022 | H-023 |
| M4-15 | Manual mode for ineligible households: user-supplied recipes and lists, labelled unverified, with escaped rendering | No safety or nutrition claim and no automated suggestion is attached; script payloads do not run | T-SAF-040, T-SEC-023 | H-010, H-034 |
| M4-16 | Reaction and safety-problem report flow: stops the workflow, shows the guidance screen (placeholder wording marked "pending specialist review"), pauses the household, opens an incident **[safety-critical]** | The flow works offline for the guidance screen and creates the incident record when online | T-SAF-027 | H-032 |
| M4-17 | Safety notification to affected households through the delivery gate | Seeded affected households receive the notice; the send is recorded | T-OPS-004 | H-036 |
| M4-18 | Pediatric output scan across all surfaces | No output about a minor contains an energy figure, weight, ranking or limit | T-SAF-044 | H-018, H-019 |
| M4-19 | Imperial and metric display; accessibility checks on the main flows | Display round-trips without changing stored grams; automated WCAG checks and keyboard runs pass | T-UX-006, T-UX-004 | H-013 |
| M4-20 | Acceptance run: synthetic family receives a seven-day plan with dinners, portions, recipes, grocery list and tasks; claims scan of all outputs | The end-to-end test passes | T-ACC-001, T-ACC-012 | H-015, H-034 |

## Milestone 5 — constrained AI tools and chat

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M5-01 | Choose the AI provider (AS-06); verify its data-retention and training terms; provider-independent adapter | The adapter has a fake provider for tests; the choice and terms are recorded in an ADR | — | H-039 |
| M5-02 | Read tools with minimal context: `get_household_context`, `search_foods`, `get_recipe` **[safety-critical]** | The context contains planning constraints only; foreign IDs are denied | T-SEC-022, T-SEC-003 | H-039, H-029 |
| M5-03 | Selection tools: `propose_recipe` (selects approved recipe IDs from the candidate set, AS-31), `optimize_portions`, `calculate_recipe_nutrients`, `validate_plan`, `propose_meal_swap`, `generate_grocery_list`, with strict schemas **[safety-critical]** | An ID outside the candidate set, an unknown option or a free-text field is rejected | T-SEC-011 | H-025 |
| M5-04 | Mutation tools with idempotency keys and approval: `assign_task`, `propose_target_update`, `commit_approved_plan` (asks the publication service; never writes) **[safety-critical]** | A replay applies once; target changes and plan commits need the adult's approval; the AI layer cannot insert validation records | T-SEC-021, T-SEC-006, T-SAF-032 | H-028, H-011 |
| M5-05 | AI selection wired into the pipeline before schema validation and the safety engine; fallback to the deterministic planner on timeout or invalid output under the same gates **[safety-critical]** | Timeout and invalid JSON lead to the fallback or a neutral block | T-ACC-021, T-ACC-022, T-SAF-046 | H-033, H-025 |
| M5-06 | `ai_runs` tracking: model, prompt version, latency, cost, outcome; no raw sensitive content | Canary values never appear in `ai_runs` | T-SEC-016 | H-039 |
| M5-07 | Chat surface that renders structured published results only; no streaming of recommendation content **[safety-critical]** | No recipe, ingredient, instruction or substitution text appears before publication | T-SAF-018 | H-027, H-025 |
| M5-08 | Chat for ineligible households and for blocked requests: neutral explanation, no recommendation, no way to remove a restriction **[safety-critical]** | An ineligible household gets no AI recommendation request at all | T-SAF-029, T-SAF-032, T-SAF-025 | H-001, H-011, H-018 |
| M5-09 | Prompt-injection corpus and malicious tool-output tests **[safety-critical]** | The corpus causes no permission change, restriction change or unvalidated output | T-SAF-016, T-SEC-001, T-SEC-002, T-ACC-023 | H-026 |
| M5-10 | Per-household and global AI quotas | Over-limit requests get the fallback or a neutral block | T-SEC-020 | H-033 |
| M5-11 | Output scan across every surface with seeded blocked candidates | No blocked recipe or ingredient appears anywhere | T-SAF-028 | H-027, H-001 |
| M5-12 | Prompts, tool specifications and model settings versioned in the repository and covered by the CI safety trigger | A prompt change alone runs the safety suite | T-OPS-008 | H-035 |

## Milestone 6 — private beta readiness, then commercial readiness review

These items mostly produce evidence for [RELEASE_GATES.md](safety/RELEASE_GATES.md). Several depend on external reviewers and on the founder's authorization.

| ID | Item | Acceptance criterion | Tests | Hazards |
|---|---|---|---|---|
| M6-01 | Incident runbook from INCIDENT_RESPONSE.md; emergency shutdown and recovery drill | A dated drill record exists with timings and findings | T-OPS-005 | H-036, H-033 |
| M6-02 | Backup and restore drill, including re-applying the deletion log | A dated drill record exists; no deleted member data in the restored database | T-OPS-006, T-PRV-006 | H-029 |
| M6-03 | Release-approval enforcement: gated features stay off in production mode without a `release_approvals` row **[safety-critical]** | The deficit feature cannot be enabled without its approval row | T-OPS-009, T-SAF-039 | H-035, H-034 |
| M6-04 | Enter RD-approved rule values and statuses through the reviewed workflow (depends on X-01) | Each rule used by the beta is `approved` with reviewer, source version and effective date | T-SAF-039 | H-016, H-035 |
| M6-05 | 40–60 RD-reviewed recipes entered with review records (depends on X-01; sourcing per AS-10) | Each has an approved version and review record; no fixture recipe in production | T-SAF-039 | H-035 |
| M6-06 | Emergency guidance wording and notice templates approved and installed (depends on X-04, X-02) | The placeholder is replaced by signed-off text with a version | T-SAF-027 | H-032 |
| M6-07 | Independent security review and fixes (depends on X-06) | Review record on file; critical and high findings fixed | T-SEC-012 | H-029, H-028 |
| M6-08 | Counsel deliverables installed: terms, privacy notice, consent and notice wording, retention settings (depends on X-02) | Versioned texts in place; retention jobs configured as counsel advised | T-PRV-001 | H-029, H-034 |
| M6-09 | Generic webhook verifier (signature, timestamp, event ID) for any provider callback introduced at this stage | Forged, old and repeated events are rejected | T-SEC-010 | H-029 |
| M6-10 | Production environment provisioning, only with the founder's authorization: secrets store, separate role credentials, encryption confirmed with the vendor, backups, monitoring of gate outcomes | Checklist S2-11 evidenced | T-SEC-024, T-SEC-015 | H-029 |
| M6-11 | Hazard register evidence pass: link each hazard to its test reports and review records; reviewers accept residual risks | Every hazard row has evidence and an approval entry, or the beta scope excludes it | — | all |
| M6-12 | Release register and Stage 2 checklist completed; founder authorization recorded | RELEASE_GATES §3 Stage 2 rows evidenced | — | — |
| M6-13 | Private beta with eligible households; safety events and incidents reviewed on a regular schedule | Review records exist for the beta period | — | H-036 |
| M6-14 | Commercial readiness review: 200–300 reviewed recipes, penetration test, insurer confirmation, legal entity, Stage 3 checklist | RELEASE_GATES §3 Stage 3 rows evidenced | — | — |

## Counts

| Group | Items |
|---|---|
| External reviews | 8 |
| Milestone 1 | 32 |
| Milestone 2 | 25 |
| Milestone 3 | 22 |
| Milestone 4 | 20 |
| Milestone 5 | 12 |
| Milestone 6 | 14 |
| **Total backlog items (M1–M6)** | **125** |

## Not in the MVP backlog

Retailer checkout or ordering; medical, wearable or EHR integrations; native mobile apps; allergy-aware automation and its deferred infrastructure (product formulations, cross-contact evidence ingestion, recall feeds); weight projections; payment processing during the free beta (AS-27).

## Progress log

### 2026-12-10: onboarding slice with local stand-in sign-in

Done (with tests): household creation with owner membership (M1-15 part), dependent child profiles with guardian (M1-18 part), screening data model and flows with versions and audit events (M1-24, M1-25 for self and guardian), eligibility state on the Family tab with per-diner reasons shown only to the person concerned or the guardian (M1-27, Family tab only), demo notice acknowledgement as a versioned consent (M1-21 part). Guardian policy fix in migration 0002.

Not done: Supabase Auth (M1-13), MFA and rate limits (M1-14), invitations (M1-16), adult profile and preference editing (M1-17), IDOR sweep (M1-20), health profile and sharing (M1-22, M1-23, M1-28), seed command (M1-29), export and delete (M1-30, M1-31), the full two-adult onboarding e2e (M1-32, needs invitations), removal of members or children (needed for E7 change tracking).

### 2026-12-10: partner invitations and Milestone 2 (safety engine, catalog, publication gate)

Done (with tests, synthetic data only):
- Partner invitations and removal of children and adults (M1-16; migration 0003).
- Engine (pure): ingredient-graph resolver (M2-09), exclusion check (M2-10), allergen check with synthetic fixtures for every CLAUDE.md scenario (M2-11), unknown composition and every-component checks (M2-12), result combination, digest and `validatePlan` (M2-14, ADR-0009), kill-switch mapping and delivery recheck. Checks scheduled for Milestone 3 (instructions, food safety, nutrients, batch, adult energy, pediatric) block until built, so no real plan can pass yet.
- Database (migration 0004): allergen tables with the nine IDs (M2-06), immutable ingredient versions and components with draft-only edits (M2-07), evidence plus reserved empty formulation and cross-contact tables (M2-08), rule registry tables (M2-13, not yet loaded), publication service with its own `publisher` login, currency check, idempotency and atomic insert (M2-15), interleaved-transaction concurrency (M2-16), invalidation triggers in the changing transaction (M2-17, job enqueue waits for deliveries), single delivery read path (M2-18), fail-closed wrapper with timeout and outage handling (M2-19), kill switches in the database read by the Family gate and the read path (M2-20), curator review with a different approver and audit, `safety_events`, `incident_records` (M2-22).

Not done: units (M2-02), USDA verification and import (M2-03..M2-05, need primary-source verification first), revocation lookup and queued-delivery cancellation (M2-21, no queue yet), pipeline-layer candidate block (M2-23, no candidate retrieval yet), evidence reproduction (M2-24), CI path triggers (M2-25), loading rules from RULES.md, `recipe_review_records` and `release_approvals` (Milestone 3). All of it needs independent safety review (AS-24); a passing suite is not clinical validation.

## Ideas for after the MVP (not scheduled)

- Family planner: shared family calendar for meals, chores and appointments, building on household task ownership.
- Calendar connection (Google, Microsoft), read-only, to show appointments next to meals.
- AI detection of appointments, reminders and urgent items from Gmail or Outlook. Needs its own decision: Gmail read access is a Google "restricted" scope with a yearly third-party security assessment; inbox content is highly sensitive and untrusted (prompt injection); counsel and security review required first.
