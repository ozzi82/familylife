# Release gates

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Review status | No gate has been passed. No approval in the release register has been obtained. |
| Related | [HAZARD_REGISTER.md](HAZARD_REGISTER.md), [TEST_MATRIX.md](TEST_MATRIX.md), [SAFETY_ENGINE.md](SAFETY_ENGINE.md), [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md), [RULES.md](../science/RULES.md), [THREAT_MODEL.md](../security/THREAT_MODEL.md), [DATA_MAP.md](../privacy/DATA_MAP.md), [BACKLOG.md](../BACKLOG.md) |

A gate is a condition that must be true, with evidence, before work or a release moves forward. Gates are checked by people; a checklist item is ticked only with a link to the evidence.

**A passing test suite is not clinical validation.** Tests show the software follows its rules. Whether the rules, recipes, wording and exclusion policy are appropriate is decided by qualified reviewers, recorded in the release register in §4. These gates are proposed controls. They are not legal advice and do not guarantee safety.

No deployment, paid service purchase or public release happens without the founder's explicit authorization, whatever the state of the gates.

## 1. Rules that apply to every gate

| # | Rule |
|---|---|
| U1 | **No unresolved critical or high safety defects.** A safety defect is any failure of a control listed in the hazard register. Critical or high means it could contribute to a hazard rated Catastrophic or Critical |
| U2 | **All in-scope tests are green.** In scope means every test in TEST_MATRIX whose milestone is at or before the gate. No test is skipped, suppressed or deleted to pass. A deferred-infrastructure test (T-SAF-012, T-SAF-013) is in scope as written |
| U3 | **Every rule used by the release is `approved`** in RULES.md and the rule tables, with a named reviewer, source version and effective date. From private beta onward only; before that, draft rules run on synthetic data only |
| U4 | **Safety-critical changes had independent human review.** Changes to the safety engine, publication service, eligibility, rules, mappings, recipes, instruction templates, AI configuration and database grants are reviewed by a qualified person other than the author. An AI code review does not count (AS-24) |
| U5 | **Documents are current:** hazard register, test matrix, threat model, data map, rule registry, assumptions and ADRs match what was built |
| U6 | **Lint, typecheck, unit, integration and end-to-end suites pass in CI** on the release commit, with a frozen lockfile and clean dependency and secret scans |
| U7 | **Only synthetic data** in the repository, CI and staging |
| U8 | **No claims** of certification, endorsement, compliance or insurance coverage anywhere unless confirmed in writing and recorded in §4 |

## 2. Milestone gates

A milestone is done when its gate is passed. Milestone gates are engineering gates; they do not authorize any release to users.

### Milestone 0 — design documents

| # | Criterion | Evidence | Status |
|---|---|---|---|
| M0-G1 | PRD, architecture, threat model, hazard register, data provenance model, rule registry, safety engine design, test matrix, incident response, release gates, data map, backlog and assumptions exist and cross-reference consistently | Files in `docs/`; ID cross-check | Not passed (documents drafted; founder review pending) |
| M0-G2 | Founder has read and accepted or amended the documents and the open assumptions | Founder sign-off noted in ASSUMPTIONS.md | Not passed |
| M0-G3 | ADR-0002 to ADR-0006 reviewed; safety-critical ADR-0003 has an independent reviewer identified | ADR status | Not passed |
| M0-G4 | Sourcing started for RD, counsel and insurance broker (BACKLOG "External reviews to start now") | Contact log | Not passed |

### Milestone 1 — authentication, household privacy and eligibility

| # | Criterion | Evidence | Status |
|---|---|---|---|
| M1-G1 | U1, U2, U4, U5, U6, U7 hold for Milestone 1 scope | CI report | Not passed |
| M1-G2 | Database roles and RLS work as in ADR-0003: T-SEC-004, T-SEC-005, T-SEC-019, T-SEC-024 pass | Test report | Not passed |
| M1-G3 | Cross-tenant and spouse access denied; export and delete work: T-ACC-017, T-ACC-018, T-ACC-019, T-ACC-020, T-SEC-003 pass | Test report | Not passed |
| M1-G4 | Eligibility gate blocks every non-`NONE_REPORTED` case: T-SAF-030, T-SAF-031, T-SAF-042, T-SAF-015 pass | Test report | Not passed |
| M1-G5 | No health data in logs or analytics: T-SEC-016, T-PRV-005 pass | Test report | Not passed |
| M1-G6 | Dependency versions chosen from official documentation and recorded in an ADR | ADR | Not passed |

### Milestone 2 — ingredient catalog, safety engine and publication gate

| # | Criterion | Evidence | Status |
|---|---|---|---|
| M2-G1 | U1, U2, U4, U5, U6, U7 hold for Milestone 1–2 scope | CI report | Not passed |
| M2-G2 | Every CLAUDE.md allergen and graph scenario passes at engine and pipeline layers: T-SAF-001 to T-SAF-013 as listed in TEST_MATRIX §2 | Test report | Not passed |
| M2-G3 | Allergy-ineligible households cannot reach automated planning on any path: T-SAF-029, T-SAF-017 pass | Test report | Not passed |
| M2-G4 | Publication is atomic and current; only `publisher` can write: T-SAF-021, T-SAF-033, T-SAF-034, T-SAF-036, T-SEC-006 pass | Test report | Not passed |
| M2-G5 | Fail-closed behaviour under fault injection: T-SAF-024 passes | Test report | Not passed |
| M2-G6 | Kill switches, revocation, lookup and evidence reproduction work: T-SAF-035, T-SAF-037, T-OPS-001, T-OPS-002, T-OPS-003, T-OPS-007 pass | Test report | Not passed |
| M2-G7 | Independent security review of ADR-0003 and the publication design is done or scheduled with a named reviewer | Review record | Not passed |
| M2-G8 | USDA dataset names, release, licence statement and API terms verified at the primary source before any import (ADR-0004, AS-12) | Source record with `verified_by` | Not passed |

### Milestone 3 — recipe workflow, nutrient, metabolic and portion engines

| # | Criterion | Evidence | Status |
|---|---|---|---|
| M3-G1 | U1, U2, U4, U5, U6, U7 hold for Milestone 1–3 scope | CI report | Not passed |
| M3-G2 | Calculations reconcile and conserve: T-ACC-003, T-ACC-004, T-ACC-005, T-NUT-001, T-NUT-002, T-NUT-004, T-NUT-005 pass | Test report | Not passed |
| M3-G3 | Adult energy safeguards and exclusions enforced: T-SAF-026, T-SAF-038, T-ACC-002, T-ACC-014, T-NUT-007 pass with fixture parameters | Test report | Not passed |
| M3-G4 | Minors are protected: T-SAF-025, T-ACC-013, T-NUT-015, T-NUT-016 pass | Test report | Not passed |
| M3-G5 | No target changes from noisy or inadequate data, and none without approval: T-ACC-015, T-ACC-016, T-NUT-008, T-NUT-009 pass | Test report | Not passed |
| M3-G6 | Instructions come only from approved templates with typed references: T-SAF-014, T-SAF-043 pass | Test report | Not passed |
| M3-G7 | Recipe fixtures are synthetic and labelled; no fixture can be marked `approved` in production mode | Code review; T-SAF-039 | Not passed |
| M3-G8 | An RD is engaged and has received RULES.md and the recipe review workflow | Engagement record | Not passed |

### Milestone 4 — weekly planning, grocery and tasks

| # | Criterion | Evidence | Status |
|---|---|---|---|
| M4-G1 | U1, U2, U4, U5, U6, U7 hold for Milestone 1–4 scope | CI report | Not passed |
| M4-G2 | Synthetic family acceptance test passes end to end: T-ACC-001, T-ACC-026, T-ACC-027, T-ACC-028 | Test report | Not passed |
| M4-G3 | Swap is atomic and preserves unaffected meals: T-ACC-006, T-ACC-007 | Test report | Not passed |
| M4-G4 | Every delivery surface uses the gate: T-SAF-022, T-SAF-023, T-SAF-045, T-SAF-046, T-SAF-019 pass | Test report | Not passed |
| M4-G5 | Manual content is labelled unverified; notices present; claims lint clean: T-SAF-040, T-UX-001, T-UX-005, T-ACC-012 | Test report | Not passed |
| M4-G6 | Reaction-report mechanism works with placeholder wording clearly marked as not approved: T-SAF-027 | Test report | Not passed |
| M4-G7 | Accessibility checks pass: T-UX-004 | Test report | Not passed |

### Milestone 5 — constrained AI tools and chat

| # | Criterion | Evidence | Status |
|---|---|---|---|
| M5-G1 | U1, U2, U4, U5, U6, U7 hold for Milestone 1–5 scope | CI report | Not passed |
| M5-G2 | The AI cannot publish, mint validation records, edit restrictions or reach unauthorized profiles: T-SEC-006, T-SEC-012, T-SAF-032, T-SEC-003 | Test report | Not passed |
| M5-G3 | Injection and unsafe-output tests pass: T-SAF-016, T-SEC-001, T-SEC-002, T-SEC-011, T-ACC-023 | Test report | Not passed |
| M5-G4 | No streaming of unvalidated content; blocked candidates appear nowhere: T-SAF-018, T-SAF-028 | Test report | Not passed |
| M5-G5 | AI failure handled under the same gates: T-ACC-021, T-ACC-022, T-SEC-020 | Test report | Not passed |
| M5-G6 | AI context is minimal and `ai_runs` holds no sensitive content: T-SEC-022, T-SEC-016 | Test report | Not passed |
| M5-G7 | AI provider chosen; its data-retention and training terms verified and sent to counsel | Vendor record | Not passed |

### Milestone 6 — private beta readiness, then commercial readiness review

Milestone 6 is passed when the Stage 2 gate in §3 is passed. The commercial readiness review is Stage 3.

## 3. Release-stage gates

### Stage 1 — internal demo

Audience: the founder and invited reviewers, on local or staging environments, synthetic data only, no real household.

| # | Criterion | Status |
|---|---|---|
| S1-1 | U1, U2, U5, U6, U7 hold for the milestones completed | Not passed |
| S1-2 | Every screen shows a visible "demo — synthetic data — not reviewed" marker | Not passed |
| S1-3 | Draft rules and fixture recipes are in use and labelled as such; no real personal or health data is entered | Not passed |
| S1-4 | No production environment exists | Not passed |

### Stage 2 — private beta

Audience: a small number of invited, eligible households using real data. Requires everything in Stage 1 plus:

| # | Criterion | Status |
|---|---|---|
| S2-1 | Milestone gates 1–5 passed; U1–U8 hold; the full test matrix is green for all in-scope tests | Not passed |
| S2-2 | **Every rule used by the beta is `approved`** by the reviewer named for it in RULES.md §4 (U3). A feature whose rules are not approved is switched off in production, enforced by T-SAF-039 and T-OPS-009. In particular, no deficit feature without approved R-MET-005, R-MET-006, R-ELG-001 and R-ELG-002 | Not passed |
| S2-3 | 40–60 recipes reviewed and approved by an RD, each with a review record; no synthetic fixture recipe in production (AS-02) | Not passed |
| S2-4 | Hazard register reviewed: each hazard has evidence, and its residual risk is accepted by the reviewer who owns it | Not passed |
| S2-5 | Threat model reviewed by an independent security reviewer; findings rated critical or high are fixed | Not passed |
| S2-6 | Release register (§4) rows required for private beta are obtained in writing | Not passed |
| S2-7 | Counsel has reviewed: terms, privacy notice, allergy and safety notices, consent wording, consumer health data policy, incident and retention policies, vendor contracts, the beta agreement, and has advised which laws in DATA_MAP §7 apply | Not passed |
| S2-8 | Emergency guidance wording approved by an allergy specialist and counsel ([INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §10) | Not passed |
| S2-9 | Drills done and recorded: emergency shutdown and recovery (T-OPS-005), backup and restore (T-OPS-006, T-PRV-006), revocation and lookup, reaction-report walk-through, credential rotation | Not passed |
| S2-10 | Incident contacts in place: a backup incident contact, a monitored support address, counsel and broker contacts | Not passed |
| S2-11 | Production environment provisioned with founder authorization: encryption in transit and at rest confirmed with the vendor, secrets in a secret store, separate database role credentials, backups configured, monitoring of gate outcomes | Not passed |
| S2-12 | Beta households are screened as eligible by the app's own gate; allergy automation is off; beta participants have accepted the reviewed terms and notices | Not passed |
| S2-13 | Founder's written authorization to start the beta | Not passed |

### Stage 3 — commercial release

Requires everything in Stage 2 plus:

| # | Criterion | Status |
|---|---|---|
| S3-1 | 200–300 professionally reviewed, versioned recipes (AS-02) | Not passed |
| S3-2 | All release register rows in §4 obtained, including written insurer or broker confirmation of coverage and its exclusions | Not passed |
| S3-3 | Separate legal entity and accounts established; founder work authorization reviewed where applicable | Not passed |
| S3-4 | Beta findings reviewed: every incident and safety event from the beta closed, hazard register and test matrix updated | Not passed |
| S3-5 | Penetration test done; critical and high findings fixed; open security items in THREAT_MODEL §7 resolved or accepted in writing | Not passed |
| S3-6 | Counsel review of subscription terms, marketing and store-listing claims, and applicable FDA, FTC and state requirements | Not passed |
| S3-7 | Decision recorded on separating the publication service from the AI tool host (AS-25) | Not passed |
| S3-8 | Support and incident cover adequate for the expected number of households | Not passed |
| S3-9 | Product name and trademark checked (AS-14) | Not passed |
| S3-10 | Founder's written authorization for commercial release | Not passed |

### Stage 4 — allergy automation (separate approval)

Allergy-aware automation is **off** in every earlier stage and no configuration enables it. Turning it on is a separate project with its own documented approval. It is not part of the MVP and nothing in this repository authorizes it. At minimum it requires:

| # | Criterion | Status |
|---|---|---|
| S4-1 | A separate written approval by an allergy specialist of the support policy, the allergen ontology, evidence requirements and all user-facing wording | Not obtained |
| S4-2 | Separate written legal approval | Not obtained |
| S4-3 | Separate security review of the evidence ingestion and staleness design | Not obtained |
| S4-4 | Separate written insurer confirmation that allergy-related claims are covered | Not obtained |
| S4-5 | Deferred infrastructure built and tested: product formulations, cross-contact evidence, formulation staleness, recall monitoring (with no claim of complete coverage), specific-species mappings | Not started |
| S4-6 | A new hazard analysis and test matrix for allergy automation; new tests replace the "BLOCK/UNKNOWN path only" assertions of T-SAF-012 and T-SAF-013 | Not started |
| S4-7 | A recorded founder decision | Not made |

## 4. Signed release register

Mirrors the `release_approvals` table. A row is "obtained" only when a signed, dated document from the named person or organization is on file, stating what was reviewed (documents and versions) and any conditions. Names are filled in when real people are engaged. **Every row is "not obtained".**

| # | Approval | Scope | Approver (name, credential) | Needed for | Document reference | Date | Status |
|---|---|---|---|---|---|---|---|
| RA-01 | Registered dietitian | Rules in RULES.md for adult energy, deficit, floor, trend, dinner share, portions, nutrient references; recipe review; wording | Not engaged | Private beta | — | — | Not obtained |
| RA-02 | Allergy specialist, including the exclusion policy | The allergy exclusion policy (R-ELG-003, R-ELG-004), screening questions, notices, emergency guidance wording, reaction-report flow | Not engaged | Private beta | — | — | Not obtained |
| RA-03 | Pediatric reviewer | Minors safeguards, child serving guidance, age suitability, supported age bands (R-PED-001, R-PED-002, R-PED-003) | Not engaged | Private beta | — | — | Not obtained |
| RA-04 | Clinical review (relevant clinician) | Adult exclusion criteria and screening (R-ELG-001, R-ELG-002), eating-disorder risk handling, referral wording | Not engaged | Private beta | — | — | Not obtained |
| RA-05 | Legal counsel | Terms, privacy, allergy notices, consent, subscription terms, consumer health data policies, incident and retention policies, vendor contracts, applicable FDA, FTC and state requirements, claims | Not engaged | Private beta (beta scope); commercial (full scope) | — | — | Not obtained |
| RA-06 | Security review | Threat model, ADR-0003, publication design, penetration test before commercial release | Not engaged | Private beta (review); commercial (penetration test) | — | — | Not obtained |
| RA-07 | Insurance broker or insurer: written coverage confirmation | Coverage for AI or software nutrition errors causing bodily injury, allergy claims, minors, third-party data errors, defence costs, and the exclusions; evaluation of CGL, technology E&O, professional liability, cyber and excess | Not engaged | Private beta (broker advice on whether a beta may run); commercial (written confirmation) | — | — | Not obtained |
| RA-08 | Legal entity | Separate legal entity and accounts established | Not established | Commercial; counsel to advise whether needed before the beta | — | — | Not obtained |
| RA-09 | Founder work authorization review | Immigration and work authorization review where applicable | Not done | As counsel advises; before commercial release at the latest | — | — | Not obtained |
| RA-10 | Founder authorization | Written go-ahead for each stage | Founder | Each stage | — | — | Not obtained |

Whether RA-07, RA-08 and RA-09 are needed before the private beta rather than before commercial release is a question for counsel and the broker; the table shows the latest acceptable point, not advice.

## 5. How a gate is recorded

1. The checklist row is updated with a link to the evidence (CI run, test report, signed document, drill record).
2. Approvals are entered in `release_approvals` and in §4 with the document reference and date.
3. Production-mode configuration reads `release_approvals`; a gated feature without its approval stays off (T-OPS-009).
4. A gate that was passed is re-opened if a safety-critical change, an incident or a rule change affects it.

## 6. Outstanding reviews and data gaps (as of this draft)

- No reviewer of any kind is engaged.
- No rule is approved; several have no value yet (see RULES.md §4).
- No source URL, dataset version, legal requirement or insurance coverage has been verified.
- No reviewed recipe exists.
- No code exists; every test is "not implemented".
- The emergency guidance wording is a placeholder.
