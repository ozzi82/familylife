# Scientific rule registry

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Review status | **No rule in this registry has been reviewed.** Every rule is `draft`, has no reviewer and is unverified. No source URL, version or applicability has been checked. |
| Related | [DATA_PROVENANCE.md](DATA_PROVENANCE.md), [SAFETY_ENGINE.md](../safety/SAFETY_ENGINE.md), [HAZARD_REGISTER.md](../safety/HAZARD_REGISTER.md), [TEST_MATRIX.md](../safety/TEST_MATRIX.md), [RELEASE_GATES.md](../safety/RELEASE_GATES.md) |

A rule is any clinical, nutritional, pediatric or food-safety statement that the software turns into a calculation, a limit or a block. This file is the human-readable registry. At runtime the same content lives in the `nutrition_rules`, `scientific_sources` and `safety_policy_versions` tables, and code reads rules from there, never from constants scattered in packages.

**Unreviewed clinical rules must not ship to public users.** In a production-mode configuration the safety engine blocks any check that depends on a rule whose status is not `approved` (reason code `RULE_NOT_APPROVED`, test T-SAF-039). Nothing here is medical advice or a claim of medical endorsement.

## 1. Required fields for every rule

| Field | Meaning | Constraint |
|---|---|---|
| `id` | Stable identifier, for example `R-MET-001` | Never reused. A changed rule keeps its ID and gets a new version |
| `rule_version` | Version of this rule's content | Integer, starts at 1; any change to formula, threshold, population or units makes a new version |
| `name` | Short descriptive name | |
| `source_url` | Where the rule comes from | A primary source. Must be opened and checked by the reviewer; until then marked "not yet verified" |
| `source_version` | Edition, release or publication date of the source | Recorded by the person who verifies the source. Never guessed |
| `population` | Who the rule applies to (age range, life stage, health status) and who it does not apply to | Inputs outside the population are rejected, not extrapolated |
| `units` | Units of every input and output | Stated explicitly; no implicit conversion |
| `formula_or_threshold` | The calculation, limit or condition | A value marked TBD makes the rule unusable in production |
| `rationale` | Why the rule exists and what harm it prevents | Links to hazard IDs |
| `status` | `draft`, `in_review`, `approved` or `retired` | Only `approved` is usable in production mode |
| `reviewer` | Name and credential of the qualified person who approved it | Empty until a real review; never filled by engineering or by an AI |
| `effective_date` | Date from which the approved version applies | Set at approval |
| `implemented_in` | Package that implements the rule | One owning package; others call it |
| `verified` | Whether source, version and applicability were checked against the primary source | `no` until done, with `verified_by` and `verified_at` as in DATA_PROVENANCE §1 |
| `tests` | Test IDs that check the implementation | From TEST_MATRIX |

### Status lifecycle

```
draft ──▶ in_review ──▶ approved ──▶ retired
  ▲           │
  └───────────┘ (changes requested)
```

- `draft`: written by engineering or proposed by a reviewer. Usable only with synthetic data in local, CI and staging environments.
- `in_review`: with a named qualified reviewer.
- `approved`: signed in the release register, with reviewer, source version and effective date recorded. A later edit creates a new version that starts again at `draft`; the earlier approved version stays in force until the new one is approved or the rule is retired.
- `retired`: no longer used. Recommendations and targets that depended on it are invalidated.

Changing a rule's status or content is a safety-critical change: it runs the safety test suite in CI (T-OPS-008) and needs approval by a second person (T-SEC-013).

### Test fixtures

Tests need numbers. Where a rule's value is TBD, tests use clearly labelled fixture values that exist only in test code and are rejected by production-mode configuration (AS-23). Fixture values are not listed here so that they cannot be mistaken for clinical thresholds.

## 2. Sources

Only URLs that appear in CLAUDE.md are listed. Sources that CLAUDE.md says to obtain have no URL yet.

| Source ID | Source | URL | Version | Verified |
|---|---|---|---|---|
| S-CDC-HW | CDC healthy weight guidance | https://www.cdc.gov/healthy-weight-growth/losing-weight/ | not recorded | no — not yet verified |
| S-NIDDK-BWP | NIDDK Body Weight Planner (dynamic modeling) | https://www.niddk.nih.gov/health-information/weight-management/body-weight-planner | not recorded | no — not yet verified |
| S-USDA-FDC | USDA FoodData Central | https://fdc.nal.usda.gov/api-guide/ | not recorded (see ADR-0004) | no — not yet verified |
| S-APA-FAM | APA family guidance | https://www.apa.org/obesity-guideline/parents-and-kids | not recorded | no — not yet verified |
| S-FDA-ALG | FDA food allergies | https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/food-allergies | not recorded | no — not yet verified |
| S-FDA-RECALL | FDA recalls, market withdrawals and safety alerts | https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts | not recorded | no — not yet verified |
| S-FOODSAFETY | foodsafety.gov | https://www.foodsafety.gov/ | not recorded; specific page to identify | no — not yet verified |
| S-FTC-HEALTH | FTC health products compliance guidance | https://www.ftc.gov/business-guidance/resources/health-products-compliance-guidance | not recorded | no — not yet verified |
| S-MSJ | Original publication of the Mifflin-St Jeor equation | to obtain from primary source | to obtain | no |
| S-DGA | Dietary Guidelines for Americans, current edition | to obtain from primary source | to obtain | no |
| S-DRI | National Academies Dietary Reference Intake tables | to obtain from primary source | to obtain | no |
| S-AAP | AAP pediatric guidance | to obtain from primary source | to obtain | no |
| S-HHS-PA | HHS physical activity guidance | to obtain from primary source | to obtain | no |
| S-FDA-GW | FDA general wellness guidance | to obtain from primary source | to obtain | no |
| S-FSIS | USDA FSIS cooking and storage guidance | to obtain from primary source | to obtain | no |
| S-EMERG | Specialist emergency protocol for allergic reactions | to obtain from primary source (allergy specialist) | to obtain | no |
| S-POLICY | CLAUDE.md binding MVP safety policy (internal product policy, not a scientific source) | internal document | repository version | n/a — needs specialist and counsel review |

## 3. Initial candidate rules

Every row: **status = draft, reviewer = none, verified = no, effective date = not set, rule version = 1.** These four columns are shown once here instead of on every row; the database stores them per rule.

"TBD — RD review" means the value will be supplied by a registered dietitian or the named reviewer from a primary source. Engineering does not propose a number.

### 3.1 Adult energy estimation and weight management (`metabolic-engine`)

| ID | Name | Source | Source version | Population | Units | Formula / threshold | Rationale | Implemented in | Tests |
|---|---|---|---|---|---|---|---|---|---|
| R-MET-001 | Mifflin-St Jeor resting energy estimate (labelled "BMR" in CLAUDE.md) | S-MSJ (to obtain from primary source); formula text as given in CLAUDE.md | to obtain | Adults; exact age, weight and height ranges of validity TBD — RD review. Not for minors, pregnancy or breastfeeding | Input: kg, cm, years. Output: kcal/day | `10 × kg + 6.25 × cm − 5 × age + c`, where `c = +5` for one equation and `c = −161` for the other | Starting estimate of resting energy needs for an adult. H-017 | metabolic-engine | T-NUT-006, T-ACC-002 |
| R-MET-002 | Choice of Mifflin-St Jeor coefficient | S-MSJ (to obtain); product decision in SPEC_REVIEW B6 | to obtain | Adults using the energy estimate | Enumerated choice | The adult chooses which equation (`+5` or `−161`) is used, through the private field "sex used for energy estimate", separate from gender identity. No default. If not chosen, no estimate is produced and the adult may enter a manual target inside approved bounds. Guidance text for the choice: TBD — RD review | The equation needs one of two coefficients; the app must not guess. H-017 | metabolic-engine | T-NUT-006 |
| R-MET-003 | Activity multiplier range | S-HHS-PA (to obtain) for activity context; source for multiplier values TBD — RD review | to obtain | Adults | Dimensionless multiplier | Categories and multiplier values: TBD — RD review. The multiplier is treated as uncertain: stored as a range or with an uncertainty flag, never as an exact figure | Self-reported activity is imprecise; overstated precision misleads. H-017 | metabolic-engine | T-NUT-014 |
| R-MET-004 | Maintenance energy estimate | Derived from R-MET-001 and R-MET-003 | — | Adults eligible for the estimate | kcal/day | `maintenance estimate = resting estimate × activity multiplier`, carried with the uncertainty from R-MET-003 and shown as an estimate. A manual maintenance target may replace it inside approved bounds | Basis for portions when no deficit is active, and for any deficit. H-017 | metabolic-engine | T-NUT-014, T-ACC-002 |
| R-MET-005 | Moderate deficit for eligible adults only | S-CDC-HW (not yet verified); range as proposed in CLAUDE.md | not recorded | Adults who pass R-ELG-001 and R-ELG-002 and have given consent. Never minors | Percent of maintenance estimate; kcal/day | Proposed deficit 10–20% of the maintenance estimate, subject to validated individual limits and to the floor in R-MET-006. Default value inside the range: TBD — RD review | Limits the size of any deficit. H-016 | metabolic-engine; enforced again in safety-engine | T-NUT-007, T-SAF-026, T-ACC-002 |
| R-MET-006 | Minimum adult energy floor | TBD — RD review (primary source to be chosen by the RD) | to obtain | Adults with an active deficit | kcal/day | **Value TBD — RD review. No number is proposed.** The floor always overrides the deficit: a target below it is blocked. Until this rule is approved, production blocks every deficit | Prevents targets that are too low. H-016 | safety-engine (check), metabolic-engine (calculation) | T-SAF-026, T-NUT-007 |
| R-MET-007 | Trend evaluation period | S-CDC-HW (not yet verified); period as stated in CLAUDE.md | not recorded | Adults with an active weight goal and consent | Weeks | No trend evaluation before 3–4 weeks of adequate data (R-MET-008). Exact period inside that range: TBD — RD review. Evaluation considers hunger, activity, adherence and water fluctuation | Avoids reacting to short-term noise. H-021 | metabolic-engine | T-NUT-008, T-ACC-015 |
| R-MET-008 | Data-adequacy definition | TBD — RD review | to obtain | Same as R-MET-007 | Counts and spacing of weight entries and check-ins | **Definition TBD — RD review** (minimum number of entries, spacing, completeness of check-ins). If data are inadequate the engine returns "no proposal" and never lowers a target | A trend from too few points is not a trend. H-021 | metabolic-engine | T-NUT-008 |
| R-MET-009 | No automatic step cuts | CLAUDE.md ("No automatic reductions every 10 lb"); clinical basis to confirm — RD review | — | Adults with an active weight goal | — | The system never reduces a target automatically on a schedule or on reaching a weight step. A target changes only through R-MET-010 | Prevents stacked reductions. H-016, H-021 | metabolic-engine | T-ACC-015, T-NUT-008 |
| R-MET-010 | Target changes are modest, proposed and approved | CLAUDE.md; size of a "modest" change TBD — RD review | — | Adults with an active weight goal | kcal/day or percent | A change is proposed only after R-MET-007 and R-MET-008 are met and all safety checks pass. Maximum change per proposal: TBD — RD review. The adult must approve; the new target is a new immutable version. Targets are never lowered if data are inadequate or a safety check fails | Keeps the adult in control and changes small. H-016, H-021 | metabolic-engine; approval flow in web | T-NUT-009, T-ACC-016 |
| R-MET-011 | Transition to maintenance | S-CDC-HW (not yet verified); trigger TBD — RD review | not recorded | Adults with an active weight goal | — | Conditions that trigger a proposal to move to maintenance (goal reached, duration, floor reached, repeated poor check-ins, adult's request): TBD — RD review. The move is proposed and approved, not silent. An adult can pause or stop at any time without conditions | A deficit should not continue indefinitely. H-016 | metabolic-engine | T-NUT-012 |
| R-MET-012 | No weight projections or timelines | S-NIDDK-BWP (not yet verified) | not recorded | All users | — | The app shows no projected weight, date or rate promise unless a validated dynamic model is approved as a separate rule. None is proposed for the MVP | Prevents unsupported promises. H-022, H-034 | metabolic-engine, web | T-NUT-014 |

### 3.2 Portions (`portion-engine`)

| ID | Name | Source | Source version | Population | Units | Formula / threshold | Rationale | Implemented in | Tests |
|---|---|---|---|---|---|---|---|---|---|
| R-POR-001 | Dinner share of daily energy | Product proposal (SPEC_REVIEW A2, AS-03); clinical basis TBD — RD review; S-DGA to consult (to obtain) | to obtain | Adults with a daily target | Percent of daily energy target | Proposed range 30–40%, configurable per adult inside the approved range. **Unreviewed.** The app never claims a dinner plan meets daily needs | Connects a daily target to a dinner-only plan. H-022 | portion-engine | T-NUT-010 |
| R-POR-002 | Adult portion bounds | TBD — RD review | to obtain | Adults | Fraction of batch; grams | Smallest and largest adult portion the optimizer may assign, and the smallest dinner energy for an adult: TBD — RD review | Stops the optimizer producing extreme portions. H-016, H-015 | portion-engine; enforced again in safety-engine | T-NUT-015 |

### 3.3 Eligibility and exclusions (`safety-engine`)

| ID | Name | Source | Source version | Population | Units | Formula / threshold | Rationale | Implemented in | Tests |
|---|---|---|---|---|---|---|---|---|---|
| R-ELG-001 | Adult exclusion criteria for automatic deficit | CLAUDE.md; S-CDC-HW (not yet verified); clinical definitions TBD — RD and clinician review | not recorded | Adults | Enumerated screening answers | Automatic deficit is disabled and a referral to a qualified professional is shown if the adult reports any of: pregnancy; breastfeeding; eating-disorder risk; underweight (R-ELG-002); a condition requiring clinical nutrition. An unanswered item counts as an exclusion. Exact screening questions, the list of conditions and the reconfirmation interval: TBD — RD and clinician review. The app does not diagnose | These adults need individual professional guidance. H-020 | safety-engine | T-SAF-038, T-ACC-014 |
| R-ELG-002 | Underweight definition | TBD — RD review (primary source to be chosen by the RD) | to obtain | Adults | To be defined with the threshold | **Threshold TBD — RD review. No number is proposed.** | Needed by R-ELG-001. H-020, H-016 | safety-engine | T-SAF-038 |
| R-ELG-003 | Allergy eligibility gate | S-POLICY; S-FDA-ALG for allergen definitions (not yet verified); exclusion policy needs allergy specialist review | repository version | Every intended diner | Enumerated status | Automated recommendations, AI suggestions and substitutions are allowed only if every intended diner has completed, current screening with allergy status `NONE_REPORTED` and no ambiguous declaration. `UNKNOWN`, `KNOWN` and `SUSPECTED` block. No override | The product does not support allergy management. H-001, H-002, H-009 | safety-engine | T-SAF-029, T-SAF-030, T-SAF-031, T-SAF-008 |
| R-ELG-004 | Medically motivated restrictions other than allergy | S-POLICY; AS-17; needs RD and allergy specialist review | repository version | Every intended diner | Enumerated declaration | A declared intolerance, celiac disease or other medically motivated food restriction is stored separately from allergy and from preference. In the beta it blocks automation for that diner set. A narrower policy: TBD — specialist review | These must not be conflated with allergy or treated as taste. H-040 | safety-engine | T-SAF-042 |
| R-ELG-005 | Adult and minor boundary | TBD — counsel and RD review; AS-18 | to obtain | All members | Years (age band for dependents) | Age at which a member is treated as an adult for accounts, consent and deficit eligibility, and any upper age or other limit for the deficit feature: TBD. Proposed working default in AS-18, unreviewed | Decides which safeguards apply. H-018 | safety-engine, auth | T-SAF-025, T-PRV-002 |

### 3.4 Minors (`safety-engine`, `portion-engine`)

| ID | Name | Source | Source version | Population | Units | Formula / threshold | Rationale | Implemented in | Tests |
|---|---|---|---|---|---|---|---|---|---|
| R-PED-001 | Safeguards for minors | CLAUDE.md; S-APA-FAM (not yet verified); S-AAP (to obtain) | not recorded | All minors | — | For minors the product provides parent-managed meal preferences only. Never: automated weight loss, calorie budgets, energy targets, body rankings, weight tracking or restrictive serving limits. Requests for any of these are blocked on every surface | Protects growth and a healthy relationship with food. H-018, H-019 | safety-engine | T-SAF-025, T-SAF-044, T-ACC-013 |
| R-PED-002 | Child serving guidance | Source TBD: S-AAP or S-DGA (to obtain from primary source) | to obtain | Minors, by age band | Descriptive text; any quantities TBD | Servings for children are guided by appetite and growth. Wording and any starting-serving descriptions per age band: TBD — pediatric review. No numeric energy figure and no upper limit | Gives guardians practical, non-restrictive guidance. H-018 | portion-engine | T-NUT-016, T-SAF-044 |
| R-PED-003 | Age suitability of foods | Source TBD: S-AAP (to obtain from primary source) | to obtain | Dependents in the youngest supported age bands | Age band | Which foods or forms are unsuitable for which age bands, and the youngest age band the beta supports: TBD — pediatric review. Until approved, supported age bands are restricted (AS-19) | Avoids age-inappropriate foods. H-038 | safety-engine | T-SAF-049 |

### 3.5 Nutrient calculation and references (`nutrition-engine`)

| ID | Name | Source | Source version | Population | Units | Formula / threshold | Rationale | Implemented in | Tests |
|---|---|---|---|---|---|---|---|---|---|
| R-NUT-001 | DRI references with RDA, AI and UL kept distinct | S-DRI (to obtain from primary source) | to obtain | By age and life stage as defined in the source tables | Per nutrient, as in the source | Reference values are stored with their kind: RDA, AI or UL. An AI is not shown as an RDA. A UL is a limit, never a goal. A nutrient with no reference for a life stage is shown as missing. Which nutrients the app shows: TBD — RD review. A dinner plan is never scored as meeting a daily reference | Correct use of reference values. H-012, H-022 | nutrition-engine | T-NUT-013 |
| R-NUT-002 | Nutrient amount calculation | CLAUDE.md contract; data from S-USDA-FDC (not yet verified, ADR-0004) | dataset release recorded at import | All foods in the catalog | g edible portion; nutrient unit per 100 g | `nutrient amount = edible grams × nutrient per 100 g / 100`, on a stated raw or cooked basis, with reviewed yield and retention factors (DATA_PROVENANCE §3) | The basic calculation. H-013, H-014 | nutrition-engine | T-NUT-001, T-NUT-004, T-ACC-003, T-ACC-004 |
| R-NUT-003 | Missing data and data sufficiency | CLAUDE.md contract; sufficiency threshold TBD — RD review | — | All calculations | — | Unknown is never zero. A total with a missing contributor is marked incomplete. How much missing data makes a recipe unusable for portion optimization (per nutrient, and for energy): TBD — RD review. Until set, any missing energy value blocks portion optimization for that recipe | Prevents false precision. H-012 | nutrition-engine; sufficiency check in safety-engine | T-NUT-002, T-ACC-010 |
| R-NUT-004 | Dietary pattern guidance as soft constraints | S-DGA (to obtain from primary source) | to obtain | Households | — | Variety, fibre, protein, healthy fats and whole foods are soft scoring factors in planning. Any numeric targets: TBD — RD review. Never a hard constraint and never a claim | Supports balanced plans without rigid rules. H-022 | meal-planner | T-ACC-001 |

### 3.6 Food safety (`safety-engine`, `recipe-engine`)

| ID | Name | Source | Source version | Population | Units | Formula / threshold | Rationale | Implemented in | Tests |
|---|---|---|---|---|---|---|---|---|---|
| R-FS-001 | Safe cooking temperatures | Source TBD: S-FOODSAFETY (not yet verified; specific page to identify) or S-FSIS (to obtain) | to obtain | All diners | °F and °C | Minimum internal temperatures and rest times per food category: **TBD — to be taken from the primary source and reviewed. No value is proposed.** An instruction template for a recipe with such a category must include the doneness step | Prevents undercooking. H-030 | safety-engine (check), recipe-engine (templates) | T-SAF-043 |
| R-FS-002 | Storage and leftovers | Source TBD: S-FOODSAFETY (not yet verified; specific page to identify) or S-FSIS (to obtain) | to obtain | All diners | Hours, days, °F and °C | Cooling, refrigeration, maximum storage time and reheating guidance: **TBD — to be taken from the primary source and reviewed. No value is proposed.** Leftover planning is disabled for a recipe without an approved storage rule | Prevents unsafe leftovers. H-031 | safety-engine, meal-planner | T-SAF-043 |

### 3.7 Wording and conduct (`ui`, `web`)

| ID | Name | Source | Source version | Population | Units | Formula / threshold | Rationale | Implemented in | Tests |
|---|---|---|---|---|---|---|---|---|---|
| R-UX-001 | Non-stigmatizing language and no compensatory exercise | S-APA-FAM, S-CDC-HW (not yet verified); wording review TBD — RD and clinician | not recorded | All users | — | No moralizing of food, no shame, streak penalties or competition, and no suggestion to exercise to "earn" or "burn off" food. Approved wording list: TBD | Reduces risk of disordered eating. H-019 | ui, web | T-UX-002 |
| R-UX-002 | Permitted claims | S-FTC-HEALTH (not yet verified); S-FDA-GW (to obtain); counsel review | not recorded | All product and marketing text | — | No guaranteed safety, "allergen-free", guaranteed weight loss, medical-grade accuracy, "AI nutritionist", endorsement, certification or coverage claims. The permitted-claims list: TBD — counsel | Avoids misleading users. H-034 | ui, web | T-UX-001, T-ACC-012 |

## 4. Counts and open values

- Rules listed: **30** (12 metabolic, 2 portion, 5 eligibility, 3 pediatric, 4 nutrient, 2 food safety, 2 wording). All `draft`, reviewer none, verified no.
- Sources listed: 17. Verified: 0.

Values that must come from a qualified reviewer before the dependent feature can be enabled in production:

| Open value | Rule | Reviewer needed |
|---|---|---|
| Validity ranges for the resting energy equation | R-MET-001 | RD |
| Guidance text for coefficient choice | R-MET-002 | RD |
| Activity categories and multipliers | R-MET-003 | RD |
| Default deficit inside 10–20% and individual limits | R-MET-005 | RD |
| Minimum adult energy floor | R-MET-006 | RD, clinician |
| Evaluation period and data adequacy | R-MET-007, R-MET-008 | RD |
| Maximum change per proposal | R-MET-010 | RD |
| Maintenance transition triggers | R-MET-011 | RD |
| Dinner share range | R-POR-001 | RD |
| Adult portion bounds | R-POR-002 | RD |
| Screening questions, condition list, underweight threshold | R-ELG-001, R-ELG-002 | RD, clinician |
| Allergy exclusion policy wording | R-ELG-003, R-ELG-004 | Allergy specialist, counsel |
| Adult and minor boundary | R-ELG-005 | Counsel, RD |
| Child serving wording and age suitability | R-PED-002, R-PED-003 | Pediatric reviewer |
| Nutrients shown and data-sufficiency thresholds | R-NUT-001, R-NUT-003 | RD |
| Cooking temperatures and storage times | R-FS-001, R-FS-002 | RD or food-safety reviewer |
| Wording and claims lists | R-UX-001, R-UX-002 | RD, clinician, counsel |
