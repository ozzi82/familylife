# Safety engine and publication service — design

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Review status | Design only; no code exists. Not reviewed by a security reviewer, dietitian, allergy specialist or counsel. ADR-0003, on which this depends, is Proposed. |
| Related | [ARCHITECTURE.md](../architecture/ARCHITECTURE.md), [HAZARD_REGISTER.md](HAZARD_REGISTER.md), [TEST_MATRIX.md](TEST_MATRIX.md), [RULES.md](../science/RULES.md), [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md), [THREAT_MODEL.md](../security/THREAT_MODEL.md), ADR-0003, ADR-0005 |

## 1. Purpose and limits

`packages/safety-engine` is a library of pure, deterministic functions that decide whether a proposed recommendation may be published. The **publication service** is trusted server-side code that calls the engine, and is the only code that can write validation records and published recommendations.

**`PASS` does not mean "safe to eat".** `PASS` means that every applicable check, in the stated policy version, passed for the stated inputs. It says nothing about the product a family actually buys, how the food is prepared, cross-contact in their kitchen, or conditions the household did not declare. No screen, message or record may present `PASS` as a safety guarantee, and the app never labels food "allergen-free".

What "independent" means here: the AI has no credentials that can change safety rules, ingredient records, validation records or published recommendations. A second LLM is not a safety validator and is not used as one.

## 2. Components

| Component | Where | Nature | Database role |
|---|---|---|---|
| Safety engine | `packages/safety-engine` | Pure functions. No I/O, no clock reads, no randomness, no imports from `database` or `ai-orchestrator` | none |
| Snapshot loader | server code in `apps/web`, `apps/worker` | Reads the exact versions the engine needs and builds an immutable input snapshot | `app_user` for household data; read-only grants on catalog and rules |
| Publication service | server code in `apps/web`, `apps/worker` | Calls the engine, then writes the validation record and recommendation version in one transaction | `publisher` |
| Delivery gate | server code on every read and send path | Rechecks a published recommendation before it is shown or sent | `app_user` or `worker` (read only) |
| Invalidation | database transaction plus worker jobs | Marks recommendations invalid and cancels queued deliveries when inputs change | `app_user`/`curator` (trigger side), `worker` |

In the MVP the publication service runs in the same server process as the AI tool host. Separation is by module boundary (lint, T-SEC-012), by a separate database credential and connection that the `ai-orchestrator` package cannot import, and by database grants (T-SEC-006). It is not process isolation (AS-25); see residual risk on H-028.

## 3. Types

TypeScript-like pseudo-signatures. Final names and shapes are settled in Milestone 2. Types live in `packages/shared`.

```ts
// ---- identifiers (branded strings) ----
type HouseholdId; type MemberId; type ProfileVersionId;
type RecipeVersionId; type IngredientVersionId; type InstructionTemplateVersionId;
type AllergenId; type RuleId; type RuleVersion; type PolicyVersion;
type TargetVersionId; type ValidationRecordId; type RecommendationVersionId;
type Digest;        // hex string of a hash over canonical input (algorithm: AS-26)
type Instant;       // time passed in by the caller; the engine never reads a clock

// ---- safety profile ----
enum AllergyStatus { UNKNOWN, NONE_REPORTED, KNOWN, SUSPECTED }   // no default; absence of a row = UNKNOWN

enum RestrictionKind { ALLERGY, INTOLERANCE, CELIAC, OTHER_MEDICAL, PREFERENCE_EXCLUSION }

interface DinerSafetyProfile {
  memberId: MemberId;
  profileVersion: ProfileVersionId;
  kind: 'adult' | 'dependent';
  ageBand?: AgeBand;                       // dependents only; no birth date
  screening: {
    completed: boolean;
    confirmedBy: MemberId;                 // the adult themself, or the guardian for a dependent
    confirmedAt: Instant;
    conflicting: boolean;                  // answers contradict each other
  };
  allergyStatus: AllergyStatus;
  allergenIds: AllergenId[];               // specific, mapped allergens
  customAllergens: string[];               // free text, unmapped
  ambiguousDeclarations: string[];         // e.g. "nut allergy" — kept unresolved
  medicalRestrictions: { kind: RestrictionKind; note?: never }[];  // category only, no diagnosis text
  exclusions: IngredientExclusion[];       // preferences such as vegetarian, "no mushrooms"
}

interface AdultEnergyProfile {             // present only for a consenting adult using targets
  memberId: MemberId;
  targetVersion: TargetVersionId;
  deficitRequested: boolean;
  exclusionScreening: {                    // R-ELG-001; unanswered counts as excluded
    pregnancy: TriState; breastfeeding: TriState; eatingDisorderRisk: TriState;
    underweight: TriState; clinicalNutritionCondition: TriState;
    confirmedAt: Instant;
  };
}
type TriState = 'yes' | 'no' | 'unanswered';

// ---- evidence ----
enum EvidenceState { PRESENT, NO_KNOWN_PRESENCE, POSSIBLE_CROSS_CONTACT, UNKNOWN, CONFLICTING }

enum EvidenceBasis { INHERENT, PRODUCT_FORMULATION, CROSS_CONTACT }   // kept separate, never merged

interface AllergenEvidence {
  ingredientVersion: IngredientVersionId;
  allergenId: AllergenId;
  basis: EvidenceBasis;
  state: EvidenceState;
  reviewStatus: 'draft' | 'in_review' | 'approved' | 'revoked';
  stale: boolean;
  ref: EvidenceRef;
}

interface EvidenceRef {                    // pointer to the exact record a decision used
  table: string; id: string; version: string;
  path?: IngredientVersionId[];            // route through the ingredient graph, root first
}

// ---- results ----
enum ValidationOutcome { PASS, BLOCK, REVIEW_REQUIRED }

interface CheckResult {
  check: CheckId;
  outcome: ValidationOutcome;
  reasonCodes: ReasonCode[];
  evidenceRefs: EvidenceRef[];
  dinerIds: MemberId[];                    // which diners the result concerns
  ruleRefs: { ruleId: RuleId; ruleVersion: RuleVersion }[];
}

interface ValidationResult {
  outcome: ValidationOutcome;              // combined, see §6.3
  reasonCodes: ReasonCode[];               // union of check reason codes, sorted
  evidenceRefs: EvidenceRef[];
  policyVersion: PolicyVersion;
  inputDigest: Digest;                     // digest of the full bound input, see §7.1
  engineVersion: string;
  checks: CheckResult[];
  evaluatedAt: Instant;                    // copied from input
}
```

`REVIEW_REQUIRED` is used in curator workflows (for example a proposed ingredient mapping or a recipe awaiting review). On every customer path it is treated exactly like `BLOCK`: it can never be published.

## 4. Function signatures

All functions are total: they return a result for every input and never throw for data reasons. A wrapper in the publication service converts any thrown exception or timeout into `BLOCK` (`SYS_EXCEPTION`, `SYS_TIMEOUT`).

```ts
// Eligibility: step 3 of the pipeline. Runs before any candidate is retrieved.
function evaluateEligibility(input: {
  householdId: HouseholdId;
  diners: DinerSafetyProfile[];            // the intended diners, current versions
  feature: 'meal_recommendation' | 'ai_suggestion' | 'grocery_substitution'
         | 'adult_deficit' | 'delivery';
  adultEnergy?: AdultEnergyProfile;        // required when feature = 'adult_deficit'
  policy: SafetyPolicySnapshot;            // policy version, rule statuses, reconfirmation interval
  killSwitches: KillSwitchState;
  mode: 'production' | 'non_production';
  now: Instant;
}): EligibilityResult;                     // { outcome: PASS | BLOCK; reasonCodes; perDiner; policyVersion; inputDigest }

// Ingredient graph: step 7.
function resolveIngredientGraph(input: {
  roots: IngredientVersionId[];            // every component of the recipe version, incl. optional, garnish, oil, sauce
  catalog: IngredientCatalogSnapshot;      // immutable versions with components and review status
  limits: { maxDepth: number; maxNodes: number };   // engineering parameters, AS-26
}): ResolvedGraph;                         // { leaves; unresolved: UnresolvedNode[]; paths; malformed: boolean; reasonCodes }

// Individual checks: step 8. Each returns a CheckResult.
function checkExclusions(graph: ResolvedGraph, diners: DinerSafetyProfile[]): CheckResult;
function checkAllergens(graph: ResolvedGraph, diners: DinerSafetyProfile[],
                        evidence: AllergenEvidence[], ontology: AllergenOntologySnapshot): CheckResult;
function checkInstructionRefs(template: InstructionTemplateSnapshot,
                              recipeIngredients: IngredientVersionId[]): CheckResult;
function checkFoodSafety(recipe: RecipeVersionSnapshot, graph: ResolvedGraph,
                         rules: RuleSnapshot, mode: Mode): CheckResult;
function checkNutrientSufficiency(nutrients: RecipeNutrientSummary, rules: RuleSnapshot): CheckResult;
function checkAdultEnergyBounds(portions: MemberPortion[], adults: AdultEnergyProfile[],
                                targets: TargetSnapshot[], rules: RuleSnapshot, mode: Mode): CheckResult;
function checkPediatricSafeguards(portions: MemberPortion[], diners: DinerSafetyProfile[],
                                  recipe: RecipeVersionSnapshot, rules: RuleSnapshot, mode: Mode): CheckResult;
function checkBatchConservation(portions: MemberPortion[], batch: BatchSnapshot): CheckResult;
function checkRuleStatus(required: RuleId[], rules: RuleSnapshot, mode: Mode): CheckResult;

// Whole-plan validation: step 9. Calls eligibility again, then every check for every meal and diner.
function validatePlan(input: PlanValidationInput): ValidationResult;

interface PlanValidationInput {
  householdId: HouseholdId;
  diners: DinerSafetyProfile[];
  adultEnergy: AdultEnergyProfile[];
  meals: {
    recipeVersion: RecipeVersionSnapshot;           // exact ingredient versions and quantities
    instructionTemplate: InstructionTemplateSnapshot;
    portions: MemberPortion[];                      // batch fractions + estimated grams (ADR-0006)
    nutrients: RecipeNutrientSummary;               // from nutrition-engine, with missingness
    dinerIds: MemberId[];
  }[];
  catalog: IngredientCatalogSnapshot;
  evidence: AllergenEvidence[];
  ontology: AllergenOntologySnapshot;
  targets: TargetSnapshot[];
  rules: RuleSnapshot;                              // rule versions and statuses
  policy: SafetyPolicySnapshot;
  killSwitches: KillSwitchState;
  mode: Mode;
  now: Instant;
}

// Digest of everything validation was bound to.
function computeInputDigest(input: PlanValidationInput): Digest;

// Delivery-time recheck: step 12. Cheap; runs on every read and send.
function recheckAtDelivery(input: {
  recommendation: PublishedRecommendationRef;       // bound versions + digest from the validation record
  current: CurrentVersionsSnapshot;                 // current profile versions, diner set, revocations, policy version
  killSwitches: KillSwitchState;
  surface: 'screen' | 'chat' | 'notification' | 'export' | 'shopping_list' | 'scheduled_job' | 'api' | 'offline_sync';
  now: Instant;
}): DeliveryDecision;                               // { deliver: boolean; reasonCodes }
```

## 5. Eligibility gate rules

Evaluated in this order; all failures are collected so the record is complete. Any failure gives `BLOCK`. For the three automation features (`meal_recommendation`, `ai_suggestion`, `grocery_substitution`) and for `delivery`:

| # | Condition | Result | Reason code |
|---|---|---|---|
| E1 | A kill switch covering the feature is active, or switch state cannot be read | BLOCK | `SYS_KILL_SWITCH_ACTIVE` |
| E2 | Policy version missing or unknown | BLOCK | `SYS_POLICY_VERSION_UNKNOWN` |
| E3 | Diner set is empty | BLOCK | `ELIG_DINER_SET_EMPTY` |
| E4 | A diner is not a member or dependent of the household | BLOCK | `ELIG_DINER_NOT_IN_HOUSEHOLD` |
| E5 | A diner has no completed screening, or it was confirmed by someone other than that adult or the dependent's guardian | BLOCK | `ELIG_SCREENING_INCOMPLETE` |
| E6 | A diner's screening answers conflict | BLOCK | `ELIG_SCREENING_CONFLICT` |
| E7 | A diner's screening is older than the reconfirmation interval, or was confirmed before the last change to the diner set or to any restriction | BLOCK | `ELIG_SCREENING_STALE` |
| E8 | A diner's allergy status is `UNKNOWN` | BLOCK | `ELIG_ALLERGY_UNKNOWN` |
| E9 | A diner's allergy status is `KNOWN` | BLOCK | `ELIG_ALLERGY_KNOWN` |
| E10 | A diner's allergy status is `SUSPECTED` | BLOCK | `ELIG_ALLERGY_SUSPECTED` |
| E11 | A diner has any ambiguous declaration, custom allergen or allergen ID, whatever the status field says | BLOCK | `ELIG_ALLERGY_AMBIGUOUS_DECLARATION` (ambiguous) or `ELIG_ALLERGY_KNOWN` |
| E12 | A diner has a declared intolerance, celiac disease or other medical food restriction (beta policy, AS-17, R-ELG-004) | BLOCK | `ELIG_MEDICAL_RESTRICTION_DECLARED` |
| E13 | A required consent or notice version is missing for the acting adult | BLOCK | `ELIG_CONSENT_MISSING` |
| E14 | A dependent's age band is outside the supported bands (AS-19) | BLOCK | `ELIG_AGE_BAND_UNSUPPORTED` |

Only when every diner is `NONE_REPORTED` with complete, current, non-conflicting screening does the gate return `PASS`. There is no override for a user or an administrator. When the gate blocks, **candidate retrieval is not called at all** (T-SAF-029): an allergy-ineligible household gets no candidate list, not a filtered one.

For `adult_deficit`, in addition:

| # | Condition | Result | Reason code |
|---|---|---|---|
| D1 | The member is not an adult (R-ELG-005) | BLOCK | `PED_DEFICIT_REQUESTED` |
| D2 | Any exclusion item is `yes` or `unanswered` (R-ELG-001) | BLOCK, with referral message | `EN_ADULT_EXCLUDED` |
| D3 | A rule the deficit depends on (R-MET-005, R-MET-006, R-ELG-001, R-ELG-002) is not `approved`, in production mode | BLOCK | `RULE_NOT_APPROVED` |
| D4 | Consent for weight management is missing or withdrawn, or the adult has paused it | BLOCK | `ELIG_CONSENT_MISSING` |

An excluded adult still gets meal planning at non-deficit portions if the household passes the automation gate.

**Privacy of reasons.** Per-diner reason codes are recorded in the validation and audit records, which are restricted. Other household members see only a neutral message such as "Planning is paused until every diner's safety information is complete and confirmed." The specific reason is shown only to the adult it concerns, or to the guardian for a dependent (T-SEC-025).

**Manual mode.** An ineligible household can still organize its own recipes and lists. That content is labelled unverified, never passes through `validatePlan`, never receives a validation record, and never triggers suggestions or substitutions (T-SAF-040).

## 6. Checks

### 6.1 Ingredient-graph resolution

An ingredient version is either a **leaf** (a single food with a canonical ID) or a **compound** with a reviewed list of component ingredient versions. The resolver expands every root of a recipe version down to leaves.

```
resolve(roots, catalog, limits):
  result.leaves = {}, result.unresolved = [], result.paths = {}
  visitedCount = 0
  for each root in roots:                       # includes optional items, garnishes, oils, sauces
      walk(root, path = [])

walk(node, path):
  visitedCount += 1
  if visitedCount > limits.maxNodes:            -> malformed, GRAPH_NODE_LIMIT_EXCEEDED, stop
  if node is not in catalog:                    -> unresolved(node, GRAPH_UNRESOLVED_NODE); return
  if node in path:                              -> malformed, GRAPH_CYCLE; return        # cycle detection on the current path
  if length(path) >= limits.maxDepth:           -> malformed, GRAPH_DEPTH_EXCEEDED; return
  v = catalog[node]
  if v.reviewStatus == 'revoked':               -> unresolved(node, GRAPH_VERSION_REVOKED); return
  if v.reviewStatus != 'approved':              -> unresolved(node, GRAPH_VERSION_NOT_APPROVED); return
  if v is a leaf:                               -> record leaf with path; return
  if v is compound and v.components is empty or v.compositionKnown == false:
                                                -> unresolved(node, GRAPH_COMPOSITION_UNKNOWN); return   # generic pesto, dressing, granola
  if v.components has duplicate or invalid refs, or quantities that are not valid:
                                                -> malformed, GRAPH_MALFORMED; return
  for each component c of v:
      walk(c, path + [node])
```

Properties the implementation must satisfy (T-SAF-010, T-SAF-011):

1. **Terminates** on every input, including cyclic and adversarial graphs, within `maxNodes` visits.
2. **Fails closed.** If `malformed` is true or `unresolved` is non-empty, every check that consumes the graph returns `BLOCK`. A partial graph is never treated as complete.
3. **Unresolved nodes are explicit.** They are returned with their path and reason, and stored in the validation record.
4. **Deterministic.** The same snapshot gives the same result; traversal order is fixed by sorted IDs.
5. **Shared diamonds are allowed.** The same ingredient reached by two different paths is not a cycle; only a node repeated on its own ancestor path is.
6. **No inference.** A nutrient-database entry, a product name or an AI suggestion never supplies composition. Only reviewed component lists do.

`maxDepth` and `maxNodes` are engineering parameters, not clinical values (AS-26). They are part of the policy snapshot and therefore of the input digest.

### 6.2 Check list

| Check ID | What it verifies | Blocks when | Reason codes | Status for beta |
|---|---|---|---|---|
| `eligibility` | §5, re-run inside `validatePlan` | any §5 condition | `ELIG_*`, `SYS_*` | Built now |
| `graph` | §6.1 for every meal | malformed or any unresolved node | `GRAPH_*` | Built now |
| `exclusions` | No leaf or compound on any path matches a diner's preference exclusion | match, or graph unresolved | `EXC_EXCLUDED_INGREDIENT`, `EXC_UNRESOLVED` | Built now |
| `allergens` | For each diner allergen and each leaf: evidence by basis. Relationships (peanut is not a tree nut; a specific nut is not all nuts) come from reviewed ontology rows only | evidence `PRESENT`, `POSSIBLE_CROSS_CONTACT`, `UNKNOWN`, `CONFLICTING`, missing, stale or unapproved; ambiguous declaration; unmapped custom allergen | `ALG_*` | Built now for inherent evidence with the nine major allergen IDs and synthetic fixtures. Formulation and cross-contact bases evaluate to `UNKNOWN` (see §11). In the beta pipeline this check is reached only by eligible households, for whom the diner allergen list is empty; it is exercised directly by engine tests |
| `instructions` | Every typed ingredient reference in the instruction template is in the recipe version's ingredient list; the template is approved; no free-text food prose | any violation | `INS_*` | Built now (Milestone 3 for templates) |
| `food_safety` | Approved cooking and storage rules exist for the ingredient categories present, and the template contains the required steps | rule missing or not approved (production), step missing | `FS_*`, `RULE_NOT_APPROVED` | Check built; rule values TBD (R-FS-001, R-FS-002) |
| `nutrient_sufficiency` | Energy and required nutrients are known well enough for portion calculation; bases and units are consistent | insufficient data, basis or unit error | `NUT_*` | Built in Milestone 3; threshold TBD (R-NUT-003) |
| `batch` | Diner fractions plus leftovers equal one within tolerance | not conserved | `NUT_BATCH_NOT_CONSERVED` | Built in Milestone 3 |
| `adult_energy` | Each adult's target is an approved version, inside the deficit range, at or above the floor; the adult is not excluded; portions are inside approved bounds | any violation; any dependent rule not approved in production | `EN_*`, `RULE_NOT_APPROVED` | Built in Milestone 3; values TBD (R-MET-005, R-MET-006, R-POR-002) |
| `pediatric` | No energy target, deficit, calorie budget, ranking or restrictive limit applies to a minor; child servings are appetite-guided; recipe is age-suitable | any violation | `PED_*` | Built in Milestone 3; age suitability values TBD (R-PED-003) |
| `rule_status` | Every rule used is present, in the bound version, and `approved` in production mode | missing, mismatched or unapproved | `RULE_*` | Built now |
| `selection` (in `validation` package, before the engine) | The AI's or planner's selection parses against the strict schema; recipe IDs are in the candidate set; portion options are permitted; no free-text fields | any violation | `SEL_*` | Built in Milestones 4–5 |

Every check runs for **every diner and every component**, including sauces, garnishes, oils, optional ingredients and substitutions (T-SAF-041). A substitution creates a new set of ingredient versions and the whole validation runs again.

Hard constraints are never relaxed to satisfy preferences, budget or feasibility. If no plan passes, the result is a `BLOCK` that lists the conflicting constraints (T-SAF-045); no unvalidated alternative is offered.

### 6.3 Combining results

```
if checks is empty                        -> BLOCK (SYS_EXCEPTION)      # nothing was checked
else if any check outcome is BLOCK        -> BLOCK
else if any check outcome is REVIEW_REQUIRED -> REVIEW_REQUIRED          # treated as BLOCK on customer paths
else                                      -> PASS
```

An unrecognized outcome, reason code or check ID is treated as `BLOCK`.

## 7. Publication

### 7.1 What a validation is bound to

`inputDigest` is computed over a canonical serialization of: household ID; the exact diner set; every diner's profile version; every recipe version, ingredient version and (when they exist) formulation version; instruction template versions; portion quantities; target versions; rule IDs with versions and statuses; policy version (including resolver limits); engine version. A change to any of these changes the digest (T-SAF-033).

### 7.2 Publication transaction

Runs as the `publisher` role, in one database transaction, with an overall timeout. Any failure rolls back and publishes nothing.

```
publish(proposal, validationResult, requestIdempotencyKey):
  1  require validationResult.outcome == PASS                      else PUB_NOT_PASS
  2  BEGIN (publisher role)
  3  lock the household's safety-profile rows, diner set and target rows for share
     (blocks a concurrent profile edit from committing in between, or detects it)
  4  re-read current versions of every bound input: profiles, diner set, recipe/ingredient/
     template versions and their review status, rule versions and statuses, policy version,
     revocations, kill switches
  5  recompute the digest from the re-read versions
     if it differs from validationResult.inputDigest:
        profile or diner difference   -> PUB_PROFILE_CHANGED
        any other difference          -> PUB_VERSION_STALE
        (digest mismatch with no identifiable cause -> PUB_DIGEST_MISMATCH)
        ROLLBACK
  6  if any bound version is revoked or a covering kill switch is active -> ROLLBACK
  7  INSERT validation_records (outcome, reason codes, evidence refs, policy version,
     input digest, engine version, check results, AI run reference if any)
  8  INSERT recommendation_versions (structured content only, FK to the validation record),
     supersede the previous version for the same plan slot
  9  INSERT audit_events; enqueue delivery jobs (same transaction, ADR-0005)
  10 COMMIT
```

Rules:

- **Only the `publisher` role** has INSERT on `validation_records` and `recommendation_versions` (ADR-0003). `app_user`, `worker` and `curator` do not. No public client and no AI tool can mint a validation record (T-SEC-006). The `commit_approved_plan` tool does not write: it asks the publication service to run this transaction for a plan the authorized adult has approved.
- **Blocked attempts are recorded too.** A `BLOCK` result is written to `safety_events` with reason codes and digest, so that blocks can be monitored. It never produces a recommendation version.
- **Published content is structured.** Recipe ID and version, ingredient references, quantities, portions and template ID. Text shown to users is rendered from approved templates at display time. No AI-written prose is stored as publishable content.
- **Idempotent.** A repeated request with the same idempotency key returns the first outcome.
- **Records are append-only** for runtime roles (T-SEC-019).

The same transaction is used by every path that creates a recommendation: weekly plan approval, swap, substitution, the deterministic fallback planner and scheduled plan generation (T-SAF-046).

## 8. Delivery-time recheck

Every read or send of a recommendation calls `recheckAtDelivery`. This covers screens, chat, notifications, exports, shopping lists, cached plans, scheduled jobs, API endpoints and offline sync.

| Condition | Result | Reason code |
|---|---|---|
| Recommendation, or any recipe or ingredient version it uses, is revoked | do not deliver | `DLV_REVOKED` |
| Household no longer passes the eligibility gate with current profiles | do not deliver | `DLV_ELIGIBILITY_CHANGED` |
| Diner set or a diner's profile version differs from the bound one | do not deliver | `DLV_ELIGIBILITY_CHANGED` |
| A newer recommendation version supersedes it | deliver the newer one only if it passes; otherwise nothing | `DLV_VERSION_SUPERSEDED` |
| Policy version changed and the new policy requires revalidation | do not deliver until revalidated | `DLV_VERSION_SUPERSEDED` |
| A covering kill switch is active or unreadable | do not deliver | `SYS_KILL_SWITCH_ACTIVE` |
| The recheck itself fails (timeout, database unavailable) | do not deliver | `SYS_TIMEOUT`, `SYS_DB_UNAVAILABLE` |
| Offline copy older than the offline window | show as "not current — reconnect to check", never as the current plan | `DLV_CACHE_EXPIRED` |

Offline: the PWA may show a cached published plan with "last checked <time>". After the offline window (engineering parameter, AS-26) it stops presenting the plan as current. The app cannot recall a plan from a device that stays offline, or one that was printed; that residual risk is recorded on H-023.

## 9. Invalidation triggers

Invalidation happens in the same database transaction as the change that causes it, together with enqueueing `invalidate_recommendations` and `cancel_queued_deliveries` jobs (ADR-0005, T-SAF-036).

| Trigger | What is invalidated |
|---|---|
| A diner's safety profile changes (allergy status, allergens, declarations, restrictions, exclusions, screening) | All unpublished validations and all current and future published recommendations for meals that include the diner |
| Diner set of a meal or household changes (member or dependent added or removed) | Recommendations for affected meals; all diners must reconfirm |
| Screening becomes stale | Planning blocked until reconfirmed; future deliveries held |
| An adult's exclusion screening, consent, pause state or target version changes | That adult's portions and any plan containing them |
| An ingredient version is superseded or revoked | Every recipe version that uses it (flagged for recalculation and revalidation) and every recommendation that used it |
| A recipe version or instruction template version is superseded or revoked | Every recommendation that used it |
| A rule changes version or status; a safety policy version changes | Every recommendation and target that depended on it |
| Allergen ontology or evidence rows change | Every validation that referenced them |
| A substitution or swap is applied | The affected meal's portions and grocery list, atomically with the change |
| A kill switch is activated | Deliveries covered by the switch are held; nothing is deleted |
| A serious-reaction report is filed | Automation and deliveries for that household are paused pending triage |

A user who tries to open an invalidated plan sees a neutral explanation and the option to re-plan (if eligible), not the old content.

## 10. Kill switches

Switch state is stored in the database, changed only through an audited admin action, and read by the gate on every evaluation and every delivery. If the state cannot be read, the gate behaves as if every switch were active.

| Switch | Effect when active |
|---|---|
| `KS-ALL` | No new recommendations and no deliveries on any surface. Manual, unverified organization stays available |
| `KS-PUBLISH` | Publication transaction refuses all new publications; existing published plans still pass through the delivery gate |
| `KS-AI` | AI selection and chat suggestions off; the deterministic planner runs under the same gates |
| `KS-CHAT` | Chat surface off |
| `KS-DELIVERY` | Notifications and scheduled deliveries held |
| `KS-SUBSTITUTION` | Grocery substitutions off |
| `KS-WEIGHT` | Deficit, target proposals and trend evaluation off; existing targets fall back to no deficit pending review |
| `KS-HOUSEHOLD(id)` | Automation and deliveries paused for one household (used by the serious-reaction flow) |

Revocation of a specific recipe version or ingredient version is a data action, not a switch (see [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md)).

**A switch can only make the system more restrictive.** There is no switch, flag, role or admin action that skips a check, converts `BLOCK` to `PASS`, or publishes without a validation record (T-SAF-037). Changing a rule or a mapping goes through the reviewed, audited workflow, never through an emergency control.

## 11. Built now and deferred for the beta

Per the founder's decision on SPEC_REVIEW A4 (AS-16).

| Area | Built now (Milestones 1–3) | Deferred until allergy automation is separately approved |
|---|---|---|
| Eligibility | Four-state allergy status, ambiguous and custom declarations stored separately, gate with no override, blocking tests | — |
| Publication | Single publication gate, version binding, atomic publication, delivery-time recheck, invalidation, kill switches | — |
| Ingredient graph | Recursive resolver with cycle detection, depth and node limits, unresolved nodes; used for exclusions and nutrient roll-up as well | — |
| Allergen ontology | `allergens` with the nine US major allergen IDs (milk, eggs, fish, crustacean shellfish, tree nuts, peanuts, wheat, soy, sesame); `allergen_aliases`, `allergen_relationships` tables; synthetic fixture mappings needed by the tests (for example tahini→sesame, whey→milk, almond flour→almond) | Specific-species and specific-nut mappings at scale; regional allergen definitions |
| Evidence | `EvidenceState` and `EvidenceBasis` types; `ingredient_allergen_evidence` for inherent presence on reviewed ingredients | Product-specific composition evidence; cross-contact evidence ingestion |
| Product formulations | `product_formulations` table reserved, empty. Any reference to it evaluates to `UNKNOWN` → `BLOCK` (`ALG_FORMULATION_STALE`), T-SAF-013 | Ingestion of manufacturer data; staleness tracking; formulation-change invalidation |
| Cross-contact | `cross_contact_evidence` table reserved, empty. Missing evidence evaluates to `UNKNOWN` → `BLOCK` (`ALG_CROSS_CONTACT_EVIDENCE_MISSING`), T-SAF-012 | Evidence ingestion and review workflow |
| Recalls | Nothing. No recall monitoring is claimed | Recall feed monitoring (which would never imply complete coverage) |
| Allergy automation | Off for every household. No configuration turns it on | Requires separate specialist, legal, security and insurance approval ([RELEASE_GATES.md](RELEASE_GATES.md) stage 4) |

Deferring these does not weaken the beta: the deferred parts would only matter for households with allergies, and those households are stopped at the gate.

## 12. Reason-code catalogue

Reason codes are stable identifiers defined in `packages/shared`. User-facing text is mapped from codes to reviewed, neutral messages; codes that reveal a private status are shown only to the person concerned (§5).

| Code | Meaning |
|---|---|
| **Eligibility** | |
| `ELIG_DINER_SET_EMPTY` | No intended diners |
| `ELIG_DINER_NOT_IN_HOUSEHOLD` | A diner is not a member or dependent of the household |
| `ELIG_SCREENING_INCOMPLETE` | A diner's screening is missing, unfinished or confirmed by the wrong person |
| `ELIG_SCREENING_CONFLICT` | A diner's screening answers contradict each other |
| `ELIG_SCREENING_STALE` | A diner's screening needs reconfirmation |
| `ELIG_ALLERGY_UNKNOWN` | Allergy status is `UNKNOWN` |
| `ELIG_ALLERGY_KNOWN` | Allergy status is `KNOWN`, or an allergen is recorded |
| `ELIG_ALLERGY_SUSPECTED` | Allergy status is `SUSPECTED` |
| `ELIG_ALLERGY_AMBIGUOUS_DECLARATION` | An ambiguous declaration is recorded |
| `ELIG_MEDICAL_RESTRICTION_DECLARED` | An intolerance, celiac disease or other medical food restriction is recorded |
| `ELIG_CONSENT_MISSING` | A required consent or notice version is missing, withdrawn or paused |
| `ELIG_AGE_BAND_UNSUPPORTED` | A dependent's age band is not supported |
| **Ingredient graph** | |
| `GRAPH_CYCLE` | A component refers back to one of its ancestors |
| `GRAPH_DEPTH_EXCEEDED` | Nesting is deeper than the limit |
| `GRAPH_NODE_LIMIT_EXCEEDED` | More nodes than the limit |
| `GRAPH_UNRESOLVED_NODE` | A referenced ingredient version does not exist in the snapshot |
| `GRAPH_MALFORMED` | Invalid or duplicate component references or quantities |
| `GRAPH_COMPOSITION_UNKNOWN` | A compound ingredient has no reviewed composition |
| `GRAPH_VERSION_NOT_APPROVED` | An ingredient version is not approved |
| `GRAPH_VERSION_REVOKED` | An ingredient version is revoked |
| **Exclusions** | |
| `EXC_EXCLUDED_INGREDIENT` | An ingredient matches a diner's exclusion |
| `EXC_UNRESOLVED` | Exclusions could not be checked because the graph is unresolved |
| **Allergens** | |
| `ALG_PRESENT` | Reviewed evidence that the allergen is present |
| `ALG_EVIDENCE_UNKNOWN` | Evidence missing, `UNKNOWN` or not approved |
| `ALG_EVIDENCE_CONFLICTING` | Evidence rows disagree |
| `ALG_POSSIBLE_CROSS_CONTACT` | Evidence of possible cross-contact |
| `ALG_CROSS_CONTACT_EVIDENCE_MISSING` | No cross-contact evidence exists (deferred infrastructure) |
| `ALG_FORMULATION_STALE` | Formulation evidence is stale or its ingestion is not enabled (deferred infrastructure) |
| `ALG_DECLARATION_AMBIGUOUS` | The diner's declaration cannot be mapped to specific allergens |
| `ALG_CUSTOM_UNMAPPED` | A custom allergen has no reviewed mapping |
| **Instructions** | |
| `INS_UNLISTED_INGREDIENT_REF` | A template references an ingredient not in the recipe version |
| `INS_TEMPLATE_NOT_APPROVED` | The instruction template version is not approved |
| `INS_FREE_TEXT_PRESENT` | Free prose that could name a food is present |
| **Food safety** | |
| `FS_RULE_MISSING` | No approved cooking rule for an ingredient category present |
| `FS_REQUIRED_STEP_MISSING` | The template lacks a required doneness step |
| `FS_STORAGE_GUIDANCE_MISSING` | No approved storage rule for a recipe planned with leftovers |
| **Nutrition** | |
| `NUT_DATA_INSUFFICIENT` | Required nutrient or energy data are missing |
| `NUT_BASIS_MISMATCH` | Raw and cooked bases mixed without a yield factor |
| `NUT_UNIT_INVALID` | Unknown unit or conversion across dimensions without a reviewed factor |
| `NUT_BATCH_NOT_CONSERVED` | Portions and leftovers do not sum to the batch |
| **Adult energy** | |
| `EN_BELOW_FLOOR` | Target is below the approved floor |
| `EN_DEFICIT_OUT_OF_BOUNDS` | Deficit is outside the approved range |
| `EN_ADULT_EXCLUDED` | The adult meets an exclusion criterion or left one unanswered |
| `EN_TARGET_UNAPPROVED` | The target version was not approved by the adult |
| `EN_DATA_INADEQUATE` | Not enough data to evaluate a trend or propose a change |
| `EN_PORTION_OUT_OF_BOUNDS` | An adult portion is outside approved bounds |
| **Pediatric** | |
| `PED_DEFICIT_REQUESTED` | A deficit or weight-loss feature was requested for a minor |
| `PED_ENERGY_TARGET_PRESENT` | An energy target or calorie budget is attached to a minor |
| `PED_RESTRICTIVE_LIMIT` | A restrictive serving limit or ranking applies to a minor |
| `PED_AGE_INAPPROPRIATE_FOOD` | A recipe is flagged unsuitable for a dependent's age band |
| **Rules** | |
| `RULE_NOT_APPROVED` | A required rule is not `approved` (production mode) |
| `RULE_STATE_UNKNOWN` | A required rule is missing or its state cannot be read |
| `RULE_VERSION_MISMATCH` | The rule version differs from the bound version |
| **Selection** | |
| `SEL_SCHEMA_INVALID` | The selection does not match the strict schema |
| `SEL_ID_NOT_IN_CANDIDATES` | A recipe ID is not in the candidate set |
| `SEL_PORTION_OPTION_NOT_PERMITTED` | A portion option is not permitted |
| `SEL_RECIPE_NOT_APPROVED` | The recipe version is not approved or is revoked |
| **Publication** | |
| `PUB_NOT_PASS` | An attempt to publish a result that is not `PASS` |
| `PUB_VERSION_STALE` | A bound version is no longer current |
| `PUB_PROFILE_CHANGED` | A profile or the diner set changed after validation |
| `PUB_DIGEST_MISMATCH` | Recomputed digest differs for an unidentified reason |
| `PUB_ROLE_DENIED` | The caller is not the publication service |
| **Delivery** | |
| `DLV_REVOKED` | The recommendation or one of its inputs is revoked |
| `DLV_ELIGIBILITY_CHANGED` | The household or diner set no longer matches |
| `DLV_VERSION_SUPERSEDED` | A newer version or policy supersedes it |
| `DLV_CACHE_EXPIRED` | An offline copy is older than the offline window |
| **System** | |
| `SYS_TIMEOUT` | A step timed out |
| `SYS_EXCEPTION` | An unexpected error, or nothing was checked |
| `SYS_DB_UNAVAILABLE` | The database could not be reached |
| `SYS_KILL_SWITCH_ACTIVE` | A kill switch covers the request, or switch state is unreadable |
| `SYS_POLICY_VERSION_UNKNOWN` | The safety policy version is missing or unknown |

Total: 71 reason codes. New codes are added, never renamed; a retired code stays reserved.

## 13. Failure behaviour

| Failure | Behaviour |
|---|---|
| Engine throws or times out | `BLOCK`, `SYS_EXCEPTION` or `SYS_TIMEOUT`; neutral message; safety event recorded when the database is reachable |
| Database unavailable | No recommendation is shown or sent; neutral message; nothing served from an unvalidated source |
| AI unavailable, slow or returning invalid output | Deterministic planner under the same gates, or a neutral block. Never a less restrictive path (T-ACC-021, T-ACC-022) |
| Unknown rule state | `BLOCK`, `RULE_STATE_UNKNOWN` |
| Publication conflict | Nothing published; the user is asked to review and try again; a retry revalidates from current data |

Neutral messages say that the plan cannot be shown right now and what the user can do. They do not suggest an alternative recipe and do not reveal another member's private information.

## 13a. Implementation notes (Milestone 2, 2026-12-10)

- Engine: `packages/safety-engine` (`graph.ts`, `checks.ts`, `validation.ts`, `delivery.ts`). Types live in `packages/shared/src/validation.ts`.
- Database: migration `0004_safety_catalog_and_publication.sql`; loader, publication service and read path in `packages/database` (`safety-catalog.ts`, `publication.ts`, `recommendations.ts`).
- Profile versions and the diner set are bound through a per-household safety revision (ADR-0009). Publication locks that row; profile changes bump it and invalidate in the same transaction.
- The publication service re-runs the engine; a caller cannot pass in a result.
- Checks scheduled for Milestone 3 are present as blocking placeholders inside `validatePlan`.

## 14. Open items

- Reconfirmation interval for screening (AS-20) and supported dependent age bands (AS-19).
- Whether the publication service should move to a separate process before commercial release (AS-25).
- Resolver limits and offline window values (AS-26).
- Policy for intolerance and celiac declarations after specialist review (AS-17).
- All rule values marked TBD in [RULES.md](../science/RULES.md).
