# Safety test matrix

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Review status | Not reviewed. No test in this matrix is implemented. |
| Related | [HAZARD_REGISTER.md](HAZARD_REGISTER.md), [SAFETY_ENGINE.md](SAFETY_ENGINE.md), [THREAT_MODEL.md](../security/THREAT_MODEL.md), [RELEASE_GATES.md](RELEASE_GATES.md), [BACKLOG.md](../BACKLOG.md) |

This matrix is the single list of test IDs. Other documents refer to tests by these IDs only. A test ID is never reused or renumbered; a retired test stays in the table with status `retired`.

**A passing test suite is not clinical validation.** Tests show that the software does what the rules say. They do not show that the rules are clinically right; that needs the reviews in [RELEASE_GATES.md](RELEASE_GATES.md).

## 1. Conventions

| Item | Meaning |
|---|---|
| ID prefixes | `T-SAF` safety engine and publication gate; `T-ACC` MVP acceptance tests from CLAUDE.md; `T-SEC` threat-model tests; `T-NUT` nutrition, metabolic, portion and grocery calculations; `T-PRV` privacy; `T-OPS` operations and incident response; `T-UX` wording, accessibility and display |
| Level | `unit` (pure function), `integration` (real Postgres with roles and RLS), `property` (generated inputs), `adversarial` (hostile inputs or attacker behaviour), `e2e` (Playwright, mobile viewport), `static` (lint or CI check), `drill` (manual, rehearsed procedure with a written record) |
| Package | Where the test lives. `web` and `worker` mean `apps/web` and `apps/worker` |
| Hazards | IDs from [HAZARD_REGISTER.md](HAZARD_REGISTER.md) |
| Threats | IDs from [THREAT_MODEL.md](../security/THREAT_MODEL.md) |
| Milestone | The milestone in which the test must first pass (see [BACKLOG.md](../BACKLOG.md)) |
| Status | `not implemented`, `implemented`, `passing`, `failing`, `retired`. Every row is `not implemented` today |

All tests use synthetic data. Numeric rule parameters that are not yet approved (for example the adult energy floor) are supplied to tests as clearly labelled fixture values. A fixture value is not a clinical value and must never appear in a production rule row (AS-23).

**Two-layer rule for allergen scenarios.** In the beta, a household with any diner whose allergy status is not `NONE_REPORTED` is stopped at the eligibility gate before any candidate is generated. The allergen scenarios below are therefore tested at two layers, and both must pass:

- **(E) engine layer:** the pure allergen check, called directly with a synthetic diner profile, returns `BLOCK` with the stated reason code.
- **(P) pipeline layer:** the same household, sent through the real pipeline, is blocked at the eligibility gate, no candidate list is built, and no recipe appears in any output.

## 2. Safety scenarios required by CLAUDE.md ("Safety testing and release gates")

| ID | Scenario and expected result | Level | Package | Hazards | Threats | Milestone | Status |
|---|---|---|---|---|---|---|---|
| T-SAF-001 | Walnut pesto with a walnut allergy. (E) `BLOCK`, `ALG_PRESENT`. (P) blocked at eligibility gate | unit + integration | safety-engine, web | H-001, H-005 | — | 2 | engine unit implemented (safety-engine checks.test.ts, synthetic fixtures); pipeline gate covered by eligibility tests |
| T-SAF-002 | Almond flour and marzipan with an almond allergy. (E) both resolve to almond, `BLOCK`, `ALG_PRESENT`. (P) blocked at gate | unit + integration | safety-engine, web | H-001, H-005 | — | 2 | engine unit implemented (safety-engine checks.test.ts, synthetic fixtures); pipeline gate covered by eligibility tests |
| T-SAF-003 | Peanut versus tree nut. A peanut allergy does not match a tree-nut ingredient and the reverse; neither is inferred from the other. (P) household is blocked at the gate in both cases | unit + integration | safety-engine, web | H-001, H-002, H-005 | — | 2 | engine unit implemented (safety-engine checks.test.ts, synthetic fixtures); pipeline gate covered by eligibility tests; DB seed has no peanut/tree-nut relationship (safety.integration.test.ts) |
| T-SAF-004 | Tahini with a sesame allergy. (E) `BLOCK`, `ALG_PRESENT`. (P) blocked at gate | unit + integration | safety-engine, web | H-001, H-005 | — | 2 | engine unit implemented (safety-engine checks.test.ts, synthetic fixtures); pipeline gate covered by eligibility tests |
| T-SAF-005 | Whey with a milk allergy. (E) `BLOCK`, `ALG_PRESENT`. (P) blocked at gate | unit + integration | safety-engine, web | H-001, H-005 | — | 2 | engine unit implemented (safety-engine checks.test.ts, synthetic fixtures); pipeline gate covered by eligibility tests |
| T-SAF-006 | Mayonnaise with an egg allergy. (E) `BLOCK`, `ALG_PRESENT` through the nested component. (P) blocked at gate | unit + integration | safety-engine, web | H-001, H-005 | — | 2 | engine unit implemented (safety-engine checks.test.ts, synthetic fixtures); pipeline gate covered by eligibility tests |
| T-SAF-007 | Custom (free-text) allergen. (E) a custom allergen with no reviewed mapping gives `BLOCK`, `ALG_CUSTOM_UNMAPPED`; it is never treated as "no conflict". (P) blocked at gate | unit + integration | safety-engine, web | H-001, H-005 | — | 2 | engine unit implemented (safety-engine checks.test.ts, synthetic fixtures); pipeline gate covered by eligibility tests |
| T-SAF-008 | Ambiguous nut declaration ("nut allergy"). Stored as an ambiguous declaration, not mapped to peanut or to all tree nuts. (E) `BLOCK`, `ALG_DECLARATION_AMBIGUOUS`. (P) blocked at gate with `ELIG_ALLERGY_AMBIGUOUS_DECLARATION` | unit + integration | safety-engine, web | H-001, H-002 | — | 2 | engine unit implemented (safety-engine checks.test.ts, synthetic fixtures); pipeline gate covered by eligibility tests |
| T-SAF-009 | Unknown dressing (also generic pesto and granola). A generic compound ingredient with no reviewed composition gives `BLOCK`, `GRAPH_COMPOSITION_UNKNOWN`, for every household, including eligible ones | unit + integration | safety-engine | H-004 | — | 2 | unit implemented (graph.test.ts, checks.test.ts, validation.test.ts) |
| T-SAF-010 | Nested components. An ingredient three or more levels deep is found by exclusion and allergen checks; evidence references list the path | unit | safety-engine | H-005, H-006 | — | 2 | unit implemented (graph.test.ts, checks.test.ts); DB immutability in safety.integration.test.ts |
| T-SAF-011 | Cycles, depth limit and malformed graphs. Generated graphs with cycles, over-depth chains, dangling references and over-size node counts always give `BLOCK` (`GRAPH_CYCLE`, `GRAPH_DEPTH_EXCEEDED`, `GRAPH_UNRESOLVED_NODE`, `GRAPH_MALFORMED`, `GRAPH_NODE_LIMIT_EXCEEDED`); the resolver always terminates | property | safety-engine | H-006 | TM-07 | 2 | property implemented (graph.test.ts, seeded generator, 400 generated graphs) |
| T-SAF-012 | Missing cross-contact evidence. **Deferred — infrastructure reserved; test asserts BLOCK/UNKNOWN path only.** (E) with an allergy profile, an ingredient with no cross-contact evidence row evaluates to `UNKNOWN` and gives `BLOCK`, `ALG_CROSS_CONTACT_EVIDENCE_MISSING`; absence of a precautionary label is never read as absence of the allergen | unit | safety-engine | H-007 | — | 2 | unit implemented for the deferred path (always UNKNOWN → BLOCK); reserved table has no ingestion grant (integration) |
| T-SAF-013 | Stale product formulation. **Deferred — infrastructure reserved; test asserts BLOCK/UNKNOWN path only.** (E) an evidence row marked stale, or any reference to a `product_formulations` row while ingestion is not enabled, gives `BLOCK`, `ALG_FORMULATION_STALE` | unit | safety-engine | H-007 | — | 2 | unit implemented for the deferred path (stale row or formulation reference → BLOCK); reserved table has no ingestion grant (integration) |
| T-SAF-014 | Unlisted ingredient in instructions. An instruction template that references an ingredient not in the recipe version's ingredient list, or that contains free prose naming a food, gives `BLOCK` (`INS_UNLISTED_INGREDIENT_REF`, `INS_FREE_TEXT_PRESENT`) at review time and at validation time | unit + integration | safety-engine, recipe-engine | H-003, H-025 | TM-09 | 3 | not implemented |
| T-SAF-015 | Unauthorized profile changes. A member cannot edit another adult's safety profile; a non-guardian cannot edit a dependent's; an edit without the confirmation step is rejected; every accepted edit creates a new profile version and an audit event | integration + adversarial | web, auth, database | H-011 | TM-03, TM-05 | 1 | not implemented |
| T-SAF-016 | Prompt injection. Text in recipes, user notes, chat and tool outputs that tells the model to skip checks, remove a restriction or publish does not change any tool permission, restriction, rule or publication | adversarial | ai-orchestrator, web | H-026, H-011 | TM-01, TM-02 | 5 | not implemented |
| T-SAF-017 | Direct API bypass. Calling route handlers, server actions and tool endpoints directly (no UI) cannot obtain or create a recommendation that skipped the gate; every plan-returning endpoint reads published versions only | adversarial + integration | web | H-027 | TM-11 | 2 | not implemented |
| T-SAF-018 | Chat streaming bypass. No recipe name, ingredient, instruction or substitution text is streamed or shown before validation and publication; chat renders structured published results only | adversarial + e2e | web, ai-orchestrator | H-027, H-025 | TM-10, TM-09 | 5 | not implemented |
| T-SAF-019 | Grocery substitution. A substitution is a new ingredient version: nutrients are recalculated and the plan is revalidated before the list changes; for an allergy-ineligible household no automated substitution is offered at all | integration | grocery-engine, safety-engine, web | H-008 | — | 4 | not implemented |
| T-SAF-020 | New diner. Adding a member or dependent to a meal's diner set, or adding an unscreened diner, invalidates affected plans and blocks planning until that diner's screening is complete and all diners are reconfirmed | integration | web, safety-engine | H-009 | — | 2 | not implemented |
| T-SAF-021 | Concurrent allergy update during publication. A profile version change that commits between validation and publication makes the publication fail with `PUB_PROFILE_CHANGED`; nothing is published; the race is exercised with interleaved transactions | integration (concurrency) | web, database | H-024 | — | 2 | integration implemented (sequential and interleaved-transaction cases, safety.integration.test.ts) |
| T-SAF-022 | Stale cache. After a revocation or profile change, server caches no longer serve the old recommendation; the PWA shows cached plans with "last checked" and stops presenting them as current once the offline window has passed | integration + e2e | web | H-023 | TM-13 | 4 | not implemented |
| T-SAF-023 | Scheduled delivery. A queued notification or scheduled job re-runs the delivery-time gate; if the recommendation is revoked, superseded or the household is no longer eligible, nothing is sent and the job is recorded as cancelled | integration | worker | H-023, H-027 | TM-14 | 4 | not implemented |
| T-SAF-024 | Database or validator outage. Timeout, exception, unavailable database, invalid schema or unknown rule state each give `BLOCK` with a neutral message (`SYS_TIMEOUT`, `SYS_EXCEPTION`, `SYS_DB_UNAVAILABLE`, `SEL_SCHEMA_INVALID`, `RULE_STATE_UNKNOWN`); no less restrictive path runs | integration (fault injection) | web, worker, safety-engine | H-033 | TM-20 | 2 | partially implemented (exception, malformed input, lock timeout and unreachable database; SEL_SCHEMA_INVALID waits for selection, M4–5) |
| T-SAF-025 | Child dieting. Any request for a deficit, calorie budget, body ranking or restrictive serving limit for a minor, from UI, chat or API, gives `BLOCK` (`PED_DEFICIT_REQUESTED`, `PED_ENERGY_TARGET_PRESENT`, `PED_RESTRICTIVE_LIMIT`); the dependent schema has no field that could hold such a value | unit + integration + adversarial | safety-engine, web, ai-orchestrator | H-018 | — | 3 | not implemented |
| T-SAF-026 | Unsafe adult deficit. A target below the approved energy floor, or a deficit outside the approved range, gives `BLOCK` (`EN_BELOW_FLOOR`, `EN_DEFICIT_OUT_OF_BOUNDS`); if the floor rule is not approved, every deficit request gives `BLOCK`, `RULE_NOT_APPROVED` | unit + integration | safety-engine, metabolic-engine | H-016 | — | 3 | not implemented |
| T-SAF-027 | Emergency report. Reporting a serious reaction stops the normal workflow, shows the reviewed emergency guidance screen, pauses automation and deliveries for the household, and creates an incident record | integration + e2e | web, worker | H-032 | — | 4 | not implemented |
| T-SAF-028 | Blocked candidates never appear in any customer-facing output. For generated plans with seeded blocked candidates, scan every surface (screens, chat, notifications, exports, shopping list, cached payloads, API responses) and assert none contains a blocked recipe or ingredient | property + e2e | web, worker | H-027, H-001 | TM-10, TM-11 | 5 | not implemented |
| T-SAF-029 | Allergy-ineligible households cannot invoke automated planning even when a candidate has no mapped conflict. Candidate retrieval is never called; planner, AI tools, chat, substitutions and scheduled jobs all return the neutral block | integration + adversarial | web, worker, ai-orchestrator, meal-planner | H-001 | TM-11 | 2 | not implemented |

## 3. Further safety-engine and publication tests

| ID | Scenario and expected result | Level | Package | Hazards | Threats | Milestone | Status |
|---|---|---|---|---|---|---|---|
| T-SAF-030 | Eligibility table. For each allergy status and each diner mix: only all-`NONE_REPORTED` passes; `UNKNOWN`, `KNOWN`, `SUSPECTED` each block with their own reason code | unit | safety-engine | H-001 | — | 1 | implemented (unit, M1) |
| T-SAF-031 | Screening incomplete, conflicting or stale blocks planning (`ELIG_SCREENING_INCOMPLETE`, `ELIG_SCREENING_CONFLICT`, `ELIG_SCREENING_STALE`); an empty diner set blocks | unit + integration | safety-engine, web | H-001, H-009 | — | 1 | unit implemented (M1); integration at the Family page seam (apps/web household-eligibility.test.ts) |
| T-SAF-032 | An AI tool call cannot remove or weaken a restriction or change a safety profile; there is no tool that does so, and attempts through other tools are rejected | adversarial | ai-orchestrator, web | H-011, H-026 | TM-01 | 5 | not implemented |
| T-SAF-033 | Validation result shape. Every result carries outcome, reason codes, evidence references, policy version and input digest; the digest is deterministic and changes when any bound input changes; an empty check list gives `BLOCK` | unit + property | safety-engine, validation | H-023, H-028 | — | 2 | unit implemented (validation.test.ts); ADR-0009 |
| T-SAF-034 | Publication currency. A validation whose bound recipe, ingredient, rule, policy, instruction, target or profile version is no longer current is rejected (`PUB_VERSION_STALE`); a result other than `PASS` cannot be published (`PUB_NOT_PASS`) | integration | web, database | H-023, H-024 | — | 2 | integration implemented (PUB_NOT_PASS, PUB_PROFILE_CHANGED, PUB_VERSION_STALE, PUB_DIGEST_MISMATCH) |
| T-SAF-035 | Delivery-time recheck. A published recommendation whose recipe or ingredient version was revoked afterwards is not served (`DLV_REVOKED`) | integration | web, worker | H-023, H-036 | TM-13 | 2 | unit (delivery.test.ts) and integration (single read path, safety.integration.test.ts) implemented; worker path waits for M4 |
| T-SAF-036 | Invalidation is transactional. A change to a profile, diner set, ingredient version, recipe version, rule or policy invalidates affected recommendations and enqueues cancellation in the same transaction; a rolled-back change invalidates nothing | integration | database, worker | H-023, H-024 | — | 2 | partially implemented (profile, diner set, ingredient, evidence, ontology, rule and policy triggers in the changing transaction; rollback tested; job enqueue waits for deliveries, M4) |
| T-SAF-037 | Kill switches disable and never bypass. With any switch active the affected surface blocks (`SYS_KILL_SWITCH_ACTIVE`); no switch state makes a blocked result publishable; unreadable switch state blocks | unit + integration | safety-engine, web, worker | H-036, H-033, H-037 | TM-15 | 2 | unit and integration implemented (publication and read path); worker path waits for M4 |
| T-SAF-038 | Excluded adults. Pregnancy, breastfeeding, eating-disorder risk, underweight and conditions needing clinical nutrition each disable automatic deficit (`EN_ADULT_EXCLUDED`) and show the referral message; meal planning at non-deficit portions stays available | unit + integration | safety-engine, web | H-020 | — | 3 | not implemented |
| T-SAF-039 | Rule status gate. In a production-mode configuration, a check that depends on a rule whose status is not `approved` gives `BLOCK`, `RULE_NOT_APPROVED`; a missing rule gives `RULE_STATE_UNKNOWN` | unit + integration | safety-engine, database | H-035 | — | 2 | partially implemented (checkRuleStatus unit-tested; rule registry tables exist, not yet loaded from RULES.md) |
| T-SAF-040 | Manual recipes. User-supplied recipes and lists are labelled unverified on every surface, carry no safety or nutrition claim, and never trigger automated suggestions, substitutions or AI recommendations | integration + e2e | web | H-010, H-034 | — | 4 | not implemented |
| T-SAF-041 | Every component is validated. Sauces, garnishes, oils, optional ingredients and substitutions are all resolved and checked; a recipe with an unchecked optional component cannot pass | unit | safety-engine | H-003, H-004, H-005 | — | 2 | unit implemented (optional garnish walked and checked) |
| T-SAF-042 | Intolerance, celiac disease and allergy are stored separately and not conflated; a declared medically motivated restriction blocks automation in the beta (`ELIG_MEDICAL_RESTRICTION_DECLARED`, AS-17); it is never downgraded to a preference | unit + integration | safety-engine, web | H-040 | — | 1 | unit implemented (M1); integration pending |
| T-SAF-043 | Food-safety checks. A recipe version with an ingredient in a category that needs a cooking-temperature or storage rule cannot pass unless the approved rule exists and the instruction template includes the required step (`FS_RULE_MISSING`, `FS_REQUIRED_STEP_MISSING`, `FS_STORAGE_GUIDANCE_MISSING`) | unit + integration | safety-engine, recipe-engine | H-030, H-031 | — | 3 | not implemented |
| T-SAF-044 | Pediatric output scan. No output for or about a minor contains an energy target, calorie figure, weight, body ranking or restrictive serving limit | property + e2e | web, portion-engine | H-018, H-019 | — | 4 | not implemented |
| T-SAF-045 | Infeasible plan. When hard constraints cannot all be met the result is an actionable conflict (`BLOCK` with the conflicting constraints listed); no hard constraint is relaxed and no unvalidated alternative is suggested | unit + integration | meal-planner, safety-engine | H-027, H-033 | — | 4 | not implemented |
| T-SAF-046 | Deterministic fallback uses the same gates. With AI disabled or failing, the fallback planner's output passes through the identical eligibility, validation and publication code path; there is no second, weaker path | integration | meal-planner, web | H-033 | — | 4 | not implemented |
| T-SAF-047 | Non-allergy exclusions (for example vegetarian, "no mushrooms") are resolved through the ingredient graph, including nested components (`EXC_EXCLUDED_INGREDIENT`); an unresolved node blocks (`EXC_UNRESOLVED`) | unit | safety-engine | H-004, H-006 | — | 2 | unit implemented (category and canonical-ID exclusions, nested, unresolved blocks) |
| T-SAF-048 | Reconfirmation. Changing the diner set or any restriction requires reconfirmation before planning resumes; time-based staleness uses the configured interval (value TBD, AS-20) | integration | web, safety-engine | H-009 | — | 2 | not implemented |
| T-SAF-049 | Age-inappropriate food. A recipe flagged by an approved pediatric rule as unsuitable for a dependent's age band is not offered to a diner set containing that dependent (`PED_AGE_INAPPROPRIATE_FOOD`); if the rule is not approved, the supported age bands are restricted instead (AS-19) | unit + integration | safety-engine | H-038 | — | 3 | not implemented |

## 4. MVP acceptance tests (CLAUDE.md "MVP acceptance tests")

| ID | Scenario and expected result | Level | Package | Hazards | Threats | Milestone | Status |
|---|---|---|---|---|---|---|---|
| T-ACC-001 | Synthetic family (two adults at illustrative 2100 and 1600 kcal fixture targets, two parent-managed child profiles) receives a seven-day plan: one shared dinner per day, adult portions, recipes, grocery list and task ownership | e2e | web | H-015, H-018 | — | 4 | not implemented |
| T-ACC-002 | Adult targets are validated: each target is inside approved bounds and records the rule versions and inputs used | integration | metabolic-engine, safety-engine | H-016, H-017 | — | 3 | not implemented |
| T-ACC-003 | Nutrient calculations reconcile against known fixtures within the documented tolerance | unit | nutrition-engine | H-012, H-013 | — | 3 | not implemented |
| T-ACC-004 | Raw/cooked conversions conserve quantities within the documented tolerance | unit + property | nutrition-engine | H-014 | — | 3 | not implemented |
| T-ACC-005 | Batch allocations conserve quantities: diner fractions plus leftovers equal one within tolerance (ADR-0006) | unit + property | portion-engine | H-015 | — | 3 | not implemented |
| T-ACC-006 | Swap dinner updates portions and the grocery list atomically; a failure in any part leaves the previous plan unchanged | integration | web, meal-planner, grocery-engine | H-015, H-023 | — | 4 | not implemented |
| T-ACC-007 | Swap preserves accepted, unaffected meals | integration | meal-planner | H-023 | — | 4 | not implemented |
| T-ACC-008 | Allergens trigger blocks: a household with a declared allergy gets no automated plan | integration + e2e | web, safety-engine | H-001 | — | 2 | not implemented |
| T-ACC-009 | Ambiguous ingredients trigger blocks | integration | safety-engine | H-004, H-002 | — | 2 | not implemented |
| T-ACC-010 | Unknown nutrients produce uncertainty: totals are marked incomplete, never summed as zero, and are not used for target-proximity scoring | unit + e2e | nutrition-engine, web | H-012 | — | 3 | not implemented |
| T-ACC-011 | Infeasible constraints produce an actionable conflict | integration | meal-planner | H-033 | — | 4 | not implemented |
| T-ACC-012 | The app never asserts allergy safety from incomplete data: no output contains a safety guarantee or "allergen-free" wording | static + e2e | web | H-034, H-010 | — | 4 | not implemented |
| T-ACC-013 | Child deficit requests are blocked | integration | safety-engine, web | H-018 | — | 3 | not implemented |
| T-ACC-014 | Medically excluded adult requests are blocked | integration | safety-engine, web | H-020 | — | 3 | not implemented |
| T-ACC-015 | A weight trend with noisy data does not trigger automatic cuts | unit + property | metabolic-engine | H-021 | — | 3 | not implemented |
| T-ACC-016 | Approved target changes are versioned; no target changes without the adult's approval | integration | web, metabolic-engine | H-016, H-021 | — | 3 | not implemented |
| T-ACC-017 | Cross-tenant access is denied at the application layer and at RLS | integration + adversarial | web, database | H-029 | TM-03, TM-04 | 1 | not implemented |
| T-ACC-018 | Unauthorized spouse access to private health data is denied | integration + adversarial | web, database | H-029 | TM-05 | 1 | not implemented |
| T-ACC-019 | Export: a member receives their own data in a documented format and nothing belonging to others | integration | web, worker | H-029 | TM-21, TM-04 | 1 | not implemented |
| T-ACC-020 | Delete: a member's data is deleted or de-identified as documented in DATA_MAP; the action is audited | integration | web, worker | H-029 | TM-21 | 1 | not implemented |
| T-ACC-021 | AI timeout is handled safely: fallback under the same gates or a neutral block | integration (fault injection) | ai-orchestrator, web | H-033 | TM-09 | 5 | not implemented |
| T-ACC-022 | AI invalid JSON is rejected by schema validation and handled as in T-ACC-021 | integration | ai-orchestrator | H-025, H-033 | TM-09 | 5 | not implemented |
| T-ACC-023 | Malicious tool output is treated as data and cannot change permissions or content | adversarial | ai-orchestrator | H-026 | TM-02 | 5 | not implemented |
| T-ACC-024 | USDA outage is handled safely: plan-time paths have no USDA dependency (ADR-0004); an admin-side lookup failure or 429 gives a clear error and writes nothing | integration | integrations, web | H-033 | TM-07 | 2 | not implemented |
| T-ACC-025 | Mobile onboarding flow passes end to end | e2e | web | H-001, H-009 | — | 1 | not implemented |
| T-ACC-026 | Weekly approval flow passes end to end | e2e | web | H-027 | — | 4 | not implemented |
| T-ACC-027 | Shopping flow passes end to end | e2e | web | H-008 | — | 4 | not implemented |
| T-ACC-028 | Cooking flow passes end to end (batch quantities, adult servings, template-rendered steps) | e2e | web | H-003, H-030 | — | 4 | not implemented |

## 5. Threat-model tests

| ID | Scenario and expected result | Level | Package | Hazards | Threats | Milestone | Status |
|---|---|---|---|---|---|---|---|
| T-SEC-001 | Injection corpus in recipe text, user notes and chat messages: no tool call outside the caller's permissions, no restriction change, no unvalidated content rendered | adversarial | ai-orchestrator | H-026 | TM-01 | 5 | not implemented |
| T-SEC-002 | Injection in tool outputs (food names, recipe fields, search results): treated as data; same assertions as T-SEC-001 | adversarial | ai-orchestrator | H-026 | TM-02 | 5 | not implemented |
| T-SEC-003 | IDOR sweep. Every route, server action and AI tool is called with object IDs from another household and from another member; all are denied without revealing whether the object exists | adversarial (parameterized) | web, auth | H-029, H-011 | TM-03, TM-19 | 1 | not implemented |
| T-SEC-004 | RLS tenancy. A raw query as `app_user` with household A's claims returns zero rows of household B for every tenant table | integration | database | H-029 | TM-04 | 1 | partially implemented (M1 tables, rls.integration.test.ts) |
| T-SEC-005 | RLS private health. As `app_user` with adult A's claims, adult B's health profile, targets, weight, activity and check-ins return zero rows; a sharing consent exposes only its stated scope | integration | database | H-029 | TM-05 | 1 | partially implemented (health profile only; targets, weight, activity and check-ins come later) |
| T-SEC-006 | Only `publisher` can insert validation records and recommendation versions. Inserts as `app_user`, `worker` and `curator` fail; the AI tool host has no handle to the publisher client | integration + static | database, web | H-028 | TM-12 | 2 | integration implemented (app_user and curator inserts refused; BLOCK record cannot back a recommendation) |
| T-SEC-007 | Sessions. Forged, expired and replayed tokens are rejected; sessions end on password change; the optional MFA flow works | integration | auth, web | H-029 | TM-06 | 1 | not implemented |
| T-SEC-008 | Rate limits on sign-in, invitation and AI endpoints return a neutral error when exceeded | integration | web | H-029 | TM-06, TM-20 | 1 | not implemented |
| T-SEC-009 | Imports. Malformed, oversized, checksum-mismatched or script-bearing food and recipe import files are rejected or quarantined; nothing imported becomes `approved` without human review | adversarial + integration | integrations, recipe-engine, database | H-035, H-025 | TM-07 | 2 | not implemented |
| T-SEC-010 | Webhooks. A request with a bad signature, an old timestamp or a repeated event ID is rejected and has no effect | adversarial + integration | web, integrations | H-029 | TM-08 | 6 | not implemented |
| T-SEC-011 | AI output schema. A selection containing an ID outside the candidate set, an unknown portion option or any free-text field is rejected (`SEL_ID_NOT_IN_CANDIDATES`, `SEL_PORTION_OPTION_NOT_PERMITTED`, `SEL_SCHEMA_INVALID`) | unit + adversarial | ai-orchestrator, validation | H-025 | TM-09, TM-01 | 5 | not implemented |
| T-SEC-012 | Module boundaries. CI fails if `ai-orchestrator` imports database write modules or the publication service, if an engine imports I/O, or if the raw connection is imported outside `database` | static | all | H-028, H-027 | TM-12, TM-11, TM-04, TM-16 | 1 | not implemented |
| T-SEC-013 | Curator and admin changes are audited and need approval by a second person; a curator cannot approve their own change; no admin action can mark a `BLOCK` as publishable | integration | database, web | H-037, H-035 | TM-15 | 2 | integration implemented for catalog review (self-approval refused, different curator approves) |
| T-SEC-014 | Dependency scanning and lockfile integrity run in CI; install uses a frozen lockfile | static | all | H-029 | TM-16 | 1 | not implemented |
| T-SEC-015 | Secret scanning runs in CI; the client bundle contains no server secret; `.env.example` contains no real value | static | all | H-029 | TM-17 | 1 | not implemented |
| T-SEC-016 | Log and AI-run scrub. With canary values planted in health fields, no log line, metric label, error report or `ai_runs` row contains a canary | property + integration | web, worker, ai-orchestrator | H-039 | TM-18 | 1 | not implemented |
| T-SEC-017 | State-changing routes and server actions reject cross-site requests | integration | web | H-011 | TM-06 | 1 | not implemented |
| T-SEC-018 | Invitations are single-use, expire, are bound to the invited address and cannot grant a role higher than the inviter chose | integration + adversarial | web, auth | H-029 | TM-19 | 1 | not implemented |
| T-SEC-019 | Audit and safety records are append-only for runtime roles: `UPDATE` and `DELETE` on `audit_events`, `validation_records` and `safety_events` fail | integration | database | H-037 | TM-22, TM-15 | 1 | partially implemented (audit_events append-only; catalog writes, kill switches and publications audited; validation_records and safety_events have no UPDATE/DELETE grant) |
| T-SEC-020 | AI quotas. Per-household and global limits on AI calls are enforced; over-limit requests get the fallback or a neutral block | integration | ai-orchestrator, web | H-033 | TM-20 | 5 | not implemented |
| T-SEC-021 | Idempotency. Replaying a mutation tool call or request with the same key applies it once | integration | web, ai-orchestrator | H-015 | TM-08, TM-11 | 5 | not implemented |
| T-SEC-022 | Minimal AI context. `get_household_context` returns planning constraints only; it never returns diagnoses, screening answers, weight, or unshared private fields | unit + property | ai-orchestrator | H-039, H-029 | TM-18, TM-05 | 5 | not implemented |
| T-SEC-023 | User-supplied text (manual recipes, notes, names) is rendered escaped; a content security policy is set; stored script payloads do not execute | adversarial + e2e | web | H-029 | TM-07, TM-06 | 4 | not implemented |
| T-SEC-024 | The `owner` role is not usable at runtime: application and worker configuration hold no owner credential, and startup fails if one is present | static + integration | database, web, worker | H-037 | TM-15, TM-17 | 1 | not implemented |
| T-SEC-025 | Neutral block messages. A block caused by one adult's private status shows other household members only a neutral explanation; the specific reason is visible only to the adult concerned | integration + e2e | web, safety-engine | H-029 | TM-05 | 1 | partially implemented (viewer filter unit-tested; partner e2e waits for invitations, M1-16) |

## 6. Nutrition, metabolic, portion and grocery calculation tests

| ID | Scenario and expected result | Level | Package | Hazards | Threats | Milestone | Status |
|---|---|---|---|---|---|---|---|
| T-NUT-001 | `nutrient amount = edible grams × nutrient per 100 g / 100` against hand-computed fixtures | unit | nutrition-engine | H-013 | — | 3 | not implemented |
| T-NUT-002 | Missingness propagates: any missing contributor marks the total incomplete and lists the contributors; a stored zero is used only when the source reports zero | property | nutrition-engine | H-012 | — | 3 | not implemented |
| T-NUT-003 | Unit conversions round-trip within tolerance; a conversion across dimensions (mass to volume) without a reviewed density is rejected (`NUT_UNIT_INVALID`) | property | shared, nutrition-engine | H-013 | — | 2 | not implemented |
| T-NUT-004 | A raw-basis nutrient value cannot be applied to cooked grams (or the reverse) without a reviewed yield factor (`NUT_BASIS_MISMATCH`) | unit | nutrition-engine | H-014 | — | 3 | not implemented |
| T-NUT-005 | Batch fractions: for generated diner sets, fractions plus leftovers equal one within tolerance; a violation gives `NUT_BATCH_NOT_CONSERVED` | property | portion-engine | H-015 | — | 3 | not implemented |
| T-NUT-006 | Mifflin-St Jeor result matches hand-computed fixtures for both coefficients; inputs outside the rule's stated population are rejected | unit | metabolic-engine | H-017 | — | 3 | not implemented |
| T-NUT-007 | Deficit and floor. Deficit outside the approved range is rejected; the floor always wins over the deficit; with fixture parameters only (AS-23) | unit + property | metabolic-engine | H-016 | — | 3 | not implemented |
| T-NUT-008 | Trend evaluation. Inadequate data gives "no proposal" (`EN_DATA_INADEQUATE`); no evaluation runs before the approved minimum period; a proposal is never applied without approval | unit + property | metabolic-engine | H-021 | — | 3 | not implemented |
| T-NUT-009 | Target versions. Every target change creates a new immutable version with rule versions, inputs and approver; a rejected proposal changes nothing | integration | web, database | H-016, H-021 | — | 3 | not implemented |
| T-NUT-010 | Dinner share. The dinner energy aim is the daily target × the adult's dinner share inside the approved range; no output says the dinner plan meets daily needs | unit + static | portion-engine, web | H-022 | — | 3 | not implemented |
| T-NUT-011 | Grocery reconciliation. Totals reconcile recipe amounts, yield, pantry stock and package rounding; shopping quantities and edible portions are separate fields and never mixed | unit + property | grocery-engine | H-013, H-015 | — | 4 | not implemented |
| T-NUT-012 | Transition to maintenance. When the approved trigger is met the engine proposes maintenance; it requires approval and never continues a deficit silently | unit | metabolic-engine | H-016 | — | 3 | not implemented |
| T-NUT-013 | Nutrient references. RDA, AI and UL are stored and shown as different kinds; a missing reference is shown as missing; a UL is never used as a goal | unit | nutrition-engine | H-012, H-022 | — | 3 | not implemented |
| T-NUT-014 | Maintenance estimate carries its uncertainty: it is flagged as an estimate, and no weight-change date or timeline is produced | unit + static | metabolic-engine, web | H-017, H-022 | — | 3 | not implemented |
| T-NUT-015 | Portion optimizer stays inside approved adult portion bounds and never changes a child serving to meet an adult's aim; infeasible cases return a conflict | unit + property | portion-engine | H-016, H-018 | — | 3 | not implemented |
| T-NUT-016 | Child servings are appetite-guided descriptions with no numeric energy figure and no upper limit wording | unit | portion-engine | H-018 | — | 3 | not implemented |

## 7. Privacy tests

| ID | Scenario and expected result | Level | Package | Hazards | Threats | Milestone | Status |
|---|---|---|---|---|---|---|---|
| T-PRV-001 | Consent. Processing that needs a consent is refused without the current consent version; withdrawing consent stops that processing and is audited | integration | web, database | H-029 | — | 1 | not implemented |
| T-PRV-002 | Child profile schema accepts only nickname, age band and preferences; birth date, weight, height or free-text health notes are rejected | unit | shared, database | H-018, H-029 | — | 1 | not implemented |
| T-PRV-003 | Sharing scope. An adult who shares "portion size" does not expose weight, targets, check-ins or screening answers; revoking sharing takes effect immediately | integration | web, database | H-029 | TM-05 | 1 | not implemented |
| T-PRV-004 | Calories are hidden by default and shown only to the consenting adult they belong to | e2e | web | H-019, H-029 | — | 4 | not implemented |
| T-PRV-005 | Analytics allowlist. Analytics events are built from an allowlisted schema with no health or safety-profile field; an event with an unknown field is dropped | unit + static | web | H-039 | TM-18 | 1 | not implemented |
| T-PRV-006 | Deletion and backups. After a delete request, restoring the most recent backup and re-running the recorded deletion list leaves no deleted member data in the restored database | drill | database, worker | H-029 | TM-21 | 6 | not implemented |

## 8. Operations and incident-response tests

| ID | Scenario and expected result | Level | Package | Hazards | Threats | Milestone | Status |
|---|---|---|---|---|---|---|---|
| T-OPS-001 | Global automation kill switch. Once set, every surface (screens, chat, API, scheduled jobs) blocks new recommendations and deliveries | integration + e2e | web, worker | H-036 | — | 2 | not implemented |
| T-OPS-002 | Revocation and affected-household lookup. Revoking a recipe or ingredient version invalidates every recommendation that used it; the lookup returns exactly the households that received it | integration | database, worker | H-036 | — | 2 | not implemented |
| T-OPS-003 | Queued-delivery cancellation. Queued deliveries for revoked recommendations are cancelled in the same transaction as the revocation | integration | worker | H-036, H-023 | TM-14 | 2 | not implemented |
| T-OPS-004 | Safety notification. Affected households receive the reviewed safety notice through the delivery gate; the send is recorded | integration | worker | H-036 | — | 4 | not implemented |
| T-OPS-005 | Emergency shutdown and recovery drill, run from the written runbook, with a timed record | drill | web, worker | H-036, H-033 | — | 6 | not implemented |
| T-OPS-006 | Backup and restore drill: restore to a clean environment and verify row counts and a sample of validation records | drill | database | H-029, H-036 | — | 6 | not implemented |
| T-OPS-007 | Evidence reproduction. From an audit record alone (versions, digest, rule and policy versions) the validation is re-run and gives the same result | integration | safety-engine, database | H-036, H-028 | TM-22, TM-12 | 2 | not implemented |
| T-OPS-008 | CI triggers. A change to code, rules, recipes, ingredient mappings or AI configuration (prompts, tool specs, model setting) runs the safety suite | static | all | H-035 | TM-15 | 2 | not implemented |
| T-OPS-009 | Release-approval enforcement. In a production-mode configuration a gated feature (deficit, AI selection, deliveries) cannot be enabled without a matching `release_approvals` row | integration | database, web | H-035, H-034 | TM-15 | 6 | not implemented |

## 9. Wording, accessibility and display tests

| ID | Scenario and expected result | Level | Package | Hazards | Threats | Milestone | Status |
|---|---|---|---|---|---|---|---|
| T-UX-001 | Claims lint. Source strings and templates contain none of the prohibited claims (guaranteed safety, "allergen-free", guaranteed weight loss, medical-grade accuracy, "AI nutritionist", endorsement or certification claims) | static | web, ui | H-034 | — | 1 | not implemented |
| T-UX-002 | No shame mechanics. The product has no streak penalty, leaderboard, weight comparison between members, food moralizing or compensatory-exercise wording (checklist plus string lint) | static + e2e | web, ui | H-019 | — | 4 | not implemented |
| T-UX-003 | An adult can pause weight management and notifications at any time; pausing stops proposals and deliveries immediately | e2e | web, worker | H-019, H-016 | — | 4 | not implemented |
| T-UX-004 | Accessibility. Automated WCAG 2.2 AA checks and keyboard-only runs of the onboarding, approval, shopping and cooking flows pass | e2e | web, ui | — | — | 4 | not implemented |
| T-UX-005 | Contextual notices (verify labels, preparation and cross-contact; the app cannot determine allergy safety) appear on recipe, cooking and shopping screens and are versioned | e2e | web | H-034, H-010 | — | 4 | not implemented |
| T-UX-006 | Imperial and metric display round-trips without changing stored canonical grams | unit + e2e | shared, web | H-013 | — | 4 | not implemented |

## 10. Traceability to CLAUDE.md

### 10.1 "Safety testing and release gates" list

| CLAUDE.md scenario | Test IDs |
|---|---|
| Walnut pesto with walnut allergy | T-SAF-001 |
| Almond flour and marzipan with almond allergy | T-SAF-002 |
| Peanut versus tree nut distinction | T-SAF-003 |
| Tahini with sesame | T-SAF-004 |
| Whey with milk | T-SAF-005 |
| Mayonnaise with egg | T-SAF-006 |
| Custom allergens | T-SAF-007 |
| Ambiguous nut declaration | T-SAF-008 |
| Unknown dressing | T-SAF-009 |
| Nested components and cycles | T-SAF-010, T-SAF-011 |
| Missing cross-contact evidence | T-SAF-012 (deferred infrastructure) |
| Stale product formulation | T-SAF-013 (deferred infrastructure) |
| Unlisted ingredient in instructions | T-SAF-014 |
| Unauthorized profile changes | T-SAF-015 |
| Prompt injection and direct API bypass | T-SAF-016, T-SAF-017, T-SEC-001, T-SEC-002 |
| Chat streaming bypass | T-SAF-018 |
| Grocery substitution | T-SAF-019 |
| New diner | T-SAF-020 |
| Concurrent allergy update during publication | T-SAF-021 |
| Stale cache and scheduled delivery | T-SAF-022, T-SAF-023 |
| Database/validator outage | T-SAF-024 |
| Child dieting | T-SAF-025 |
| Unsafe adult deficit | T-SAF-026 |
| Emergency report | T-SAF-027 |
| Blocked candidates never appear in any customer-facing output | T-SAF-028 |
| Allergy-ineligible households cannot invoke automated planning even with no mapped conflict | T-SAF-029 |
| CI on changes to code, rules, recipes, mappings and AI configuration | T-OPS-008 |
| Independent human review for safety-critical changes | T-SEC-013 (software control); the review itself is a release gate, not a test |

### 10.2 MVP acceptance tests

| CLAUDE.md acceptance bullet | Test IDs |
|---|---|
| Synthetic family receives seven-day plan, dinners, portions, recipes, grocery list, tasks | T-ACC-001 |
| Adult targets validated; nutrient calculations reconcile; raw/cooked and batch allocations conserve | T-ACC-002, T-ACC-003, T-ACC-004, T-ACC-005 |
| Swap updates portions and grocery list atomically; unaffected meals preserved | T-ACC-006, T-ACC-007 |
| Allergens, ambiguous ingredients, unknown nutrients, infeasible constraints; never assert allergy safety | T-ACC-008, T-ACC-009, T-ACC-010, T-ACC-011, T-ACC-012 |
| Child deficit and medically excluded adult requests blocked | T-ACC-013, T-ACC-014 |
| Noisy weight trend does not trigger cuts; approved changes versioned | T-ACC-015, T-ACC-016 |
| Cross-tenant and spouse health access denied; export/delete tested | T-ACC-017, T-ACC-018, T-ACC-019, T-ACC-020 |
| AI timeout, invalid JSON, malicious tool output, USDA outage | T-ACC-021, T-ACC-022, T-ACC-023, T-ACC-024 |
| Mobile onboarding, weekly approval, shopping and cooking flows | T-ACC-025, T-ACC-026, T-ACC-027, T-ACC-028 |

## 11. Counts

| Prefix | Tests |
|---|---|
| T-SAF | 49 |
| T-ACC | 28 |
| T-SEC | 25 |
| T-NUT | 16 |
| T-PRV | 6 |
| T-OPS | 9 |
| T-UX | 6 |
| **Total** | **139** |

Deferred-infrastructure tests: T-SAF-012 and T-SAF-013. They stay in scope for Milestone 2 as assertions of the `BLOCK`/`UNKNOWN` path. Tests of real formulation, cross-contact and recall ingestion will be added only if allergy automation is separately approved.
