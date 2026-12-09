# Privacy data map

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Review status | **Not reviewed by counsel.** This document makes no claim of compliance with any law. Legal bases, retention periods and the applicability of every law listed in §7 are undetermined. |
| Related | [THREAT_MODEL.md](../security/THREAT_MODEL.md), [ARCHITECTURE.md](../architecture/ARCHITECTURE.md), [HAZARD_REGISTER.md](../safety/HAZARD_REGISTER.md), [INCIDENT_RESPONSE.md](../safety/INCIDENT_RESPONSE.md), [TEST_MATRIX.md](../safety/TEST_MATRIX.md) |

This map lists every category of personal data the MVP plans to hold: what, why, who can read it, whether it goes to the AI provider or to analytics, how long it is kept, and how it is deleted and exported. It describes intended design. No production system exists and the repository holds synthetic data only.

## 1. Principles

1. **Collect only what a feature needs.** No field is added "in case".
2. **Health data is private to its adult.** Another adult in the household sees it only through an explicit, scoped, revocable sharing consent. Household planning uses derived constraints (exclusions, portion size), not diagnoses or history.
3. **Treat by default as consumer health data:** anything about weight, activity, check-ins, energy targets, safety screening, allergy status and food restrictions with a medical motive (SPEC_REVIEW C2). Whether the law classifies it so is for counsel.
4. **Children:** no accounts; nickname, age band and preferences only; no birth date, weight, height or health notes (AS-07). A guardian's answers to a dependent's safety screening are the one health-related item held about a child.
5. **Never in analytics, telemetry, logs or advertising:** any health or safety-profile data. No health-targeted ads; no advertising SDKs.
6. **Minimal AI context:** the AI provider receives only what a tool call needs, as planning constraints, with no names, diagnoses or raw health values where avoidable.
7. **Consent and notices are versioned.** A disclaimer is not a substitute for a safeguard.

## 2. Column meanings

| Column | Meaning |
|---|---|
| Purpose | Why the data is processed |
| Legal basis / consent | **Proposed** basis for counsel to confirm. "Consent" means a versioned record in `consents` |
| Who can read | Intended access, enforced by application checks and RLS (ADR-0003). "Operator" means the founder or future staff with a restricted, logged, need-based admin path; this path is not yet designed in detail |
| CHD | Treated by default as consumer health data: yes or no |
| Shared with AI? | What, if anything, is sent to the AI provider |
| Analytics? | Whether any of it may appear in product analytics |
| Retention (proposed) | A placeholder for counsel to confirm (AS-28). Not a commitment |
| Deletion incl. backups | What happens on a deletion request, and in backups (§5) |
| Export | Whether the member's export includes it |

## 3. Data categories

| # | Category (tables) | Fields | Purpose | Legal basis / consent (proposed) | Who can read | CHD | Shared with AI? | Analytics? | Retention (proposed, counsel to confirm) | Deletion incl. backups | Export |
|---|---|---|---|---|---|---|---|---|---|---|---|
| D1 | **Account** (`users`, auth provider records) | Email, auth identifiers, password hash and MFA factors (held by the auth provider), display name, locale, unit preference, created and last sign-in times | Authentication; account notices | Performance of the service; acceptance of terms | The user; operator for support | No | No | Pseudonymous user ID and non-health usage events only | Life of the account; removed after account deletion following a short grace period (length TBD) | Deleted from primary data on request; auth provider record deleted through the provider; backups per §5 | Yes |
| D2 | **Household** (`households`) | Household name, settings (units, plan start day), owner reference | Group members for shared planning | Performance of the service | Household members | No | Household size and non-identifying settings only | Household ID (pseudonymous), counts | Life of the household | Deleted when the owner deletes the household or the last adult leaves; backups per §5 | Yes (to each adult member) |
| D3 | **Membership** (`memberships`, invitations) | Member-to-household link, role (`owner`, `adult`, `helper`), guardian capability, invitation address and token hash, status and dates | Authorization; invitations | Performance of the service | Household members (roles); the invited address only to the inviter and owner | No | Role only, when needed | Role counts | Life of the membership; expired invitations removed after a short period (TBD) | Deleted with the membership; backups per §5 | Yes |
| D4 | **Adult member profile** (`member_profiles`, `preferences`) | Display name or nickname, food likes and dislikes, non-medical exclusions (for example vegetarian), cooking and shopping availability | Meal planning and task assignment | Performance of the service | Household members | No (a non-medical preference) | Preferences and exclusions as planning constraints, keyed by an opaque diner reference | Aggregate, non-health preference events only if needed; default none | Life of the membership | Deleted with the member; backups per §5 | Yes |
| D5 | **Child dependent profile** (`member_profiles` with kind `dependent`, `preferences`) | Nickname, age band, food likes and dislikes, non-medical exclusions. **Nothing else.** No birth date, weight, height, photo or health notes | Plan a shared meal the child will eat; appetite-guided serving wording | Guardian's consent on the child's behalf (form and verification method for counsel, COPPA review) | Guardians; other household members see nickname and preferences for planning | No by design; counsel to confirm the status of data about minors | Age band and preferences as constraints, with an opaque reference, no nickname | **Never** | Until the guardian removes the profile or the household is deleted | Deleted with the profile or the household; backups per §5 | Yes (to guardians) |
| D6 | **Private health profile** (`health_profiles`) | Height, age or birth year (granularity TBD), sex used for energy estimate (optional, AS-08), activity level, adult exclusion-screening answers (pregnancy, breastfeeding, eating-disorder risk, underweight, condition needing clinical nutrition) as yes/no/unanswered with no detail | Energy estimate; decide whether the deficit feature may be offered | Explicit consent of the adult, versioned and withdrawable | **Only the adult it belongs to.** Not the partner, not the owner. Operator only through the restricted path | **Yes** | **No.** The AI receives at most a derived portion option or permitted range, never these fields | **Never** | While the adult uses the wellness features; deleted on withdrawal of consent or account deletion | Deleted on request or consent withdrawal; derived targets invalidated; backups per §5 | Yes (to that adult only) |
| D7 | **Safety screening and allergy status** (`safety_screenings`, `restrictions`) | Per diner: screening completion, who confirmed and when, allergy status (`UNKNOWN`, `NONE_REPORTED`, `KNOWN`, `SUSPECTED`), specific allergen IDs, custom allergens, ambiguous declarations, category of any medical food restriction (no diagnosis text), profile version | Eligibility gate; safety checks | Needed to provide the service safely; explicit consent proposed because it is health-related (counsel to confirm). Guardian confirms for a dependent | The adult concerned; the guardian for a dependent. Other household members see only the **result** as a neutral planning state, not the reason. Operator through the restricted path, and in incident response | **Yes** | **No.** Ineligible households produce no AI recommendation request at all; eligible households have nothing to send | **Never** | Life of the membership or dependent profile. Versions referenced by a validation or audit record: see D13 | Current data deleted with the member; versions referenced by audit records are handled under D13 and §5 | Yes (to the adult concerned or the guardian) |
| D8 | **Targets** (`nutrition_goals`, `target_versions`) | Goal type (maintenance, deficit, paused), energy target versions with rule versions and inputs digest, dinner share, approval records | Individual adult portions; versioned, approved changes | Explicit consent of the adult | The adult. Sharing with a partner only by scoped consent (for example "portion size" without the target) | **Yes** | Only a permitted portion option or range per opaque diner reference. Not the target, not the goal type | **Never** | While the adult uses the feature; history deleted with the health profile | As D6 | Yes (to that adult) |
| D9 | **Weight, activity and check-ins** (`weight_entries`, `activity_entries`, `wellness_checkins`) | Dated weight, activity entries, optional check-ins (hunger, energy, satisfaction) | Trend review after adequate data; proposals needing approval | Explicit consent of the adult; optional; can be paused | The adult only, unless shared by scoped consent | **Yes** | **No** raw values. If a check-in summary feature is built, its AI use needs a separate consent and review | **Never** | While the adult uses the feature; the adult can delete single entries at any time | As D6; single-entry deletion is immediate in primary data | Yes (to that adult) |
| D10 | **Recipes, plans, grocery lists, pantry, tasks** (`recipes` user-supplied, `meal_plans`, `planned_meals`, `member_portions`, `grocery_lists`, `grocery_items`, `pantry_items`, `household_tasks`) | Planned meals, published recommendation references, portions as batch fractions with estimated grams, grocery and pantry items, task assignments, user-supplied recipe text | The core service | Performance of the service | Household members. **Exception:** an adult's portion is visible to the household as a serving instruction (it has to be, to serve the meal); the energy figure behind it is visible only to that adult | Mostly no. **Adult portions are derived from health data**; treated as CHD when linked to an adult's target. User-supplied recipe text may contain anything the user types | Recipe IDs, permitted portion options, preferences, pantry and grocery items as needed for the tool call. User-supplied text is untrusted input and sent only when the user asks the AI to act on it | Non-health usage events only (plan approved, swap used, list completed). No portion sizes | Life of the household; old plans may be trimmed after a period (TBD) | Deleted with the household; a leaving member's assignments are unassigned and their portions removed; backups per §5 | Yes |
| D11 | **AI runs** (`ai_runs`, chat messages) | `ai_runs`: model, prompt version, tool names, latency, token cost, outcome code, household and user reference. **No raw prompts, no raw sensitive content.** Chat messages typed by the user: whether and how long they are stored is an open decision | Cost control, debugging, incident reconstruction | Performance of the service; legitimate operational need (counsel to confirm) | Operator. The user sees their own chat history if stored | `ai_runs` metadata: no. Chat text: may contain health details typed by the user, so treated as CHD | The user's message and minimal context are sent to the AI provider to answer it. Provider retention and training terms are not yet reviewed | Counts, latency and cost only | `ai_runs`: a limited period (TBD). Chat text: shortest period that works, or not stored (TBD) | Deleted with the account; request to the provider according to its terms (to verify); backups per §5 | Yes for stored chat history; `ai_runs` metadata on request (TBD) |
| D12 | **Consents and notices** (`consents`) | Consent or notice type, version, member, given and withdrawn times, scope (for sharing consents), who confirmed for a dependent | Prove what was agreed and when; drive feature access | Needed to demonstrate consent (counsel to confirm) | The member concerned; operator | The fact of a health-feature consent may itself reveal health interest: treated as yes | No | **Never** | Kept for a period after withdrawal or account deletion to evidence consent (TBD by counsel) | Not deleted immediately on request where needed as evidence, subject to counsel; otherwise deleted with the account | Yes |
| D13 | **Audit, safety and incident records** (`audit_events`, `safety_events`, `validation_records`, `recommendation_versions`, `incident_records`) | Recommendation ID, time, exact input and version references (including profile version IDs and the input digest), AI model and prompt version, rule and policy versions, validation outcomes and reason codes, warning and notice versions, confirmations, changes, delivery history; incident reports including what a user reported about a reaction | Reproduce a decision; incident response; evidence | Needed for safety and to establish or defend legal claims (counsel to confirm). Retention and legal holds **require counsel review** | Restricted: operator in incident response only. Stored encrypted with tighter access than ordinary data. A member can see the history of their own actions | **Yes** (reason codes and incident reports reveal health information) | No | **Never.** Only counts of gate outcomes by reason code, with no household reference, as operational metrics | TBD by counsel. Proposed approach: keep references and digests rather than copies of health values, so the record can be kept longer than the underlying data | Not removed by an ordinary deletion request while a retention duty or legal hold applies (counsel to define). Where possible the record is de-identified by deleting the profile rows it points to and keeping only version IDs and digests | Partly: a member's own action history. Full records only as counsel advises |
| D14 | **Subscriptions** (`subscriptions`) | Plan, status, dates, payment provider customer reference. **No card data is stored by the app.** Not used in the free private beta (AS-27) | Billing after the beta | Performance of the contract | The household owner; operator | No | No | Plan type and status | As required for accounting and tax (counsel and accountant to confirm) | Subscription cancelled; records kept as the law requires; backups per §5 | Yes |
| D15 | **Operational data** (logs, metrics, error reports, job records, rate-limit counters, backups) | Request metadata, pseudonymous IDs, error codes, job type and status, IP address and user agent for security purposes. **No request bodies, no health fields, no prompts** | Security, reliability, abuse prevention | Legitimate operational and security need (counsel to confirm) | Operator | No by design (verified by T-SEC-016) | No | Operational metrics only | Short period (TBD); backups per §5 | Ages out on schedule | No (not practical per user; counsel to confirm) |

Curated data that is not personal (food items, nutrients, ingredient versions, allergen ontology, reviewed recipes, rules, sources, package sizes) is not listed. Reviewer names recorded on review and approval records are personal data of staff and contractors and will be covered by their agreements.

## 4. Access summary

| Data | The adult | Partner or other adult | Guardian | Household owner | Helper | Operator | AI provider | Analytics |
|---|---|---|---|---|---|---|---|---|
| D6 Private health profile | Read/write | **None** | — | **None** | None | Restricted path | None | None |
| D7 Own safety screening | Read/write (with confirmation) | Neutral result only | — | Neutral result only | None | Restricted path | None | None |
| D7 Dependent's screening | — | Neutral result only | Read/write (with confirmation) | Neutral result only | None | Restricted path | None | None |
| D8, D9 Targets, weight, check-ins | Read/write | Only what a scoped sharing consent allows | — | None | None | Restricted path | Derived portion option only | None |
| D5 Child profile | Read (nickname, preferences) | Read (nickname, preferences) | Read/write | Read | Nickname only | Support | Age band and preferences, opaque reference | None |
| D10 Plans, lists, tasks | Read/write | Read/write | Read/write | Read/write | Assigned tasks and lists | Support | As needed per tool call | Non-health events |

Being the household owner gives no access to another adult's private health data. A guardian capability applies to dependents only, never to another adult.

Tests: T-ACC-017, T-ACC-018, T-SEC-003, T-SEC-004, T-SEC-005, T-SEC-022, T-SEC-025, T-PRV-002, T-PRV-003, T-PRV-004.

## 5. Deletion, backups and export

**Deletion request (member).** Runs as a `delete_member_data` job. It deletes D1, D4, D6, D8 and D9 for that member, their D7 rows, their memberships, stored chat history, and their portions and task assignments. Dependent profiles are deleted when the last guardian leaves or deletes them. D12 and D13 follow their own rules above. The request and its completion are audited without health content (T-ACC-020).

**Household deletion.** By the owner, with confirmation and re-authentication. Deletes D2–D5, D7, D10 and each member's household-linked data. Other adults keep their own accounts and are told beforehand.

**Backups.** Proposed approach, to be confirmed with the hosting vendor and counsel:

- Backups are encrypted and kept for a fixed rolling period (length TBD).
- Deleted data is not edited out of existing backups; it disappears when those backups expire.
- A deletion log (IDs only, no content) is kept so that, if a backup is restored, the recorded deletions are applied again before the restored system serves users (T-PRV-006).
- The user-facing notice states the backup period once it is set. Nothing here is a commitment until then.

**Export.** Runs as an `export_member_data` job under the requester's own claims, so it cannot contain another member's private data (T-ACC-019). It produces a documented machine-readable file covering the categories marked "Yes" in §3. An adult's export contains household-shared data and their own private data only. Export requires re-authentication, and the download link is short-lived.

**Consent withdrawal.** Withdrawing consent for wellness features stops the processing, invalidates targets and portions derived from them, and offers deletion of D6, D8 and D9 (T-PRV-001).

## 6. Third parties (planned, none contracted)

| Recipient | Data | Status |
|---|---|---|
| Database and auth host (Supabase assumed, AS-05) | All stored data; credentials | Not purchased. Terms, location, encryption and backup behaviour to verify. Counsel to review the contract |
| Web and worker host | Data in transit and in memory; logs | Not chosen |
| AI provider (AS-06) | User chat messages and minimal planning context | Not chosen. Retention, training use and sub-processors to verify. Counsel to review |
| Email or push provider | Address or device token; notification text, which must contain no health data | Not chosen |
| Error and metrics tooling | Operational data with no health fields | Not chosen |
| USDA FoodData Central | Nothing personal is sent; admin-side lookups only (ADR-0004) | — |

No data is sold. No data is shared for advertising. Notification text is written to reveal nothing sensitive on a lock screen (for example no portion or weight content).

## 7. Laws and rules for counsel review

Engineering has not assessed whether or how any of these apply. **Applicability not yet determined by counsel** for every row. The "why listed" column explains why the item is on the list; it is not a legal conclusion.

| Law or rule | Why it is listed | Applicability |
|---|---|---|
| FTC Health Breach Notification Rule (https://www.ftc.gov/legal-library/browse/rules/health-breach-notification-rule — not yet verified) | Named in CLAUDE.md; the app holds health-related data outside a healthcare setting | Not yet determined by counsel |
| FTC Act and FTC health products compliance guidance (https://www.ftc.gov/business-guidance/resources/health-products-compliance-guidance — not yet verified) | Health and weight-related claims | Not yet determined by counsel |
| Washington My Health My Data Act | Named in SPEC_REVIEW C2; consumer health data | Not yet determined by counsel |
| Nevada SB 370 | Named in SPEC_REVIEW C2; consumer health data | Not yet determined by counsel |
| Connecticut consumer health data provisions | Named in SPEC_REVIEW C2; consumer health data | Not yet determined by counsel |
| Other state consumer health and comprehensive privacy laws | CLAUDE.md asks for review of state consumer health privacy laws; the current list is for counsel | Not yet determined by counsel |
| CCPA/CPRA (California) | Named in CLAUDE.md | Not yet determined by counsel |
| COPPA | Named in CLAUDE.md; the app holds data about children entered by parents (SPEC_REVIEW C3) | Not yet determined by counsel |
| HIPAA | Named in CLAUDE.md; counsel to confirm whether it applies at all | Not yet determined by counsel |
| FDA boundaries, including general wellness guidance (to obtain from primary source) | Named in CLAUDE.md; intended use is general wellness, not a medical device | Not yet determined by counsel |
| GDPR and UK GDPR | Named in CLAUDE.md "if applicable"; the planned market is the United States only (AS-04) | Not yet determined by counsel |
| State breach-notification laws | Any security incident involving personal data | Not yet determined by counsel |

Questions for counsel arising from this map:

1. Which categories are "consumer health data" under each applicable law, and what consent, notice and separate-policy duties follow.
2. Whether COPPA duties attach when a parent enters a child's nickname, age band and preferences, and what guardian verification is needed.
3. Retention periods for every category, and how deletion requests interact with audit, safety and incident records and with legal holds.
4. Backup retention and whether the deletion-log approach is acceptable.
5. Whether household members' visibility of adult portions (derived from health data) needs a specific consent.
6. Vendor contracts and required terms for the database host, AI provider and messaging provider.
7. Breach notification duties and timelines; these feed [INCIDENT_RESPONSE.md](../safety/INCIDENT_RESPONSE.md).
8. Whether chat messages may be stored, for how long, and on what basis.
9. The age at which a member may hold their own account (AS-18).

## 8. Open items

- Operator access path to production data: design, logging and approval.
- Granularity of adult age (birth year or age) in D6.
- Whether chat text is stored (D11).
- All retention periods (AS-28).
