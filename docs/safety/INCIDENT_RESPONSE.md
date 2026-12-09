# Incident response

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Review status | Not reviewed by counsel, an allergy specialist, a security reviewer or an insurer. No tooling described here exists yet. Emergency wording is **pending specialist review**. |
| Related | [SAFETY_ENGINE.md](SAFETY_ENGINE.md), [HAZARD_REGISTER.md](HAZARD_REGISTER.md), [TEST_MATRIX.md](TEST_MATRIX.md), [RELEASE_GATES.md](RELEASE_GATES.md), [THREAT_MODEL.md](../security/THREAT_MODEL.md), [DATA_MAP.md](../privacy/DATA_MAP.md) |

This is the plan for what happens when something goes wrong: a person may have been harmed, unsafe content may have been shown, or data may have been exposed. It is a proposed procedure, not legal advice. **Counsel must review** retention, legal holds, and every notification duty (to users, regulators, insurers and others) before the private beta.

## 1. Severity levels

| Level | Definition | Examples | Response starts | Kill switch |
|---|---|---|---|---|
| SEV-1 | A person may have been physically harmed, or harm is likely to continue; or large-scale exposure of health data | Reported serious allergic reaction; a blocked or unvalidated recipe was shown to households; eligibility gate bypass found in production; database of health profiles exposed | Immediately, at any hour | Use first, investigate second |
| SEV-2 | A safety control failed or data was exposed without known harm, or harm is possible | Stale plan delivered after a profile change; one adult's private data shown to another; wrong nutrient or portion values published; an approved rule or recipe found to be wrong; foodborne illness report | Same day | Use if exposure may continue |
| SEV-3 | A defect in a safety-relevant area caught before it reached users, or a contained error | Failing safety test on the main branch; a curator mistake caught in review; a kill switch that was slow in a drill | Next working day | Not normally |
| SEV-4 | Operational problem with no safety or privacy effect | Outage that failed closed; AI provider down with fallback working | Normal work | No |

Target response times in hours are not set here; they depend on who is available and will be set, with counsel and the insurer, before the beta. When in doubt, choose the higher severity.

## 2. Roles

Until a team exists, **the founder is the incident lead and holds every role below.** This is a known weakness: one person cannot respond at all hours, and nobody reviews their decisions during the incident. Before the private beta there must be a named backup contact and a way for users to reach a person (see [RELEASE_GATES.md](RELEASE_GATES.md)).

| Role | Responsibility | Held by |
|---|---|---|
| Incident lead | Declares severity, decides on kill switches, coordinates, owns the record | Founder |
| Technical responder | Investigates, revokes, runs lookups, restores service | Founder |
| Communications | User notices and replies; wording from reviewed templates | Founder |
| Clinical adviser | Advice on health-related notices and on rule or recipe corrections | Not yet engaged (RD; allergy specialist; pediatric reviewer as relevant) |
| Counsel | Notification duties, legal holds, communications review, insurer notice | Not yet engaged |
| Insurance broker or insurer contact | Claim notification as the policy requires | Not yet engaged |
| Backup incident contact | Acts when the founder is unreachable | Not yet named |

## 3. Detection sources

| Source | What it catches |
|---|---|
| In-app "Report a reaction or safety problem" | Reactions, illness, wrong or worrying content |
| Support contact (email) | Anything users report |
| Safety events and gate metrics | Spikes in blocks by reason code, publication conflicts, delivery-gate refusals, kill-switch state |
| CI | Failing safety tests on changes to code, rules, recipes, mappings or AI configuration |
| Audit review | Unusual admin or curator actions, unusual access to health data |
| Security signals | Auth anomalies, rate-limit hits, dependency and secret scanning alerts |
| Reviewer findings | An RD, specialist or curator finds an error in an approved rule, recipe or mapping |
| External notices | Vendor breach notices; recall notices seen by the team. The product does not monitor recall feeds in the beta and never implies that it does |

## 4. Triage steps

1. **Record.** Open an `incident_records` row: time, source, reporter, what is known. Do not wait for certainty.
2. **Is someone in danger now?** If a user reports an ongoing serious reaction, the app has already shown the emergency guidance (§10). The responder does not give medical advice.
3. **Set severity** (§1).
4. **Contain.** For SEV-1, and for SEV-2 when exposure may continue: activate the narrowest kill switch that certainly covers the problem; if unsure, use `KS-ALL` (§5). Revoke the content involved (§6). Cancel queued deliveries (§8).
5. **Preserve evidence** (§9) before changing anything else.
6. **Find who is affected** (§7).
7. **Call counsel** for SEV-1 and SEV-2, and for any incident involving personal data. Counsel advises on notification duties, legal holds and insurer notice.
8. **Notify affected users** (§8) with reviewed wording.
9. **Fix and verify.** A fix to a rule, mapping, recipe or safety code goes through the normal reviewed path, with tests. Emergency controls disable; they never bypass a check.
10. **Recover** (§11): switches are released only by the incident lead after the fix is verified and, for SEV-1, after independent review.
11. **Review** (§12).

## 5. Kill switches

Defined in [SAFETY_ENGINE.md](SAFETY_ENGINE.md) §10. Each can only make the system more restrictive.

| Switch | Use when |
|---|---|
| `KS-ALL` | The cause is unknown, or the gate itself is in doubt |
| `KS-PUBLISH` | Validation or publication may be producing wrong results; existing plans are still trusted |
| `KS-AI` | AI selection or chat is misbehaving; the deterministic planner continues under the same gates |
| `KS-CHAT` | A problem limited to the chat surface |
| `KS-DELIVERY` | Notifications or scheduled deliveries may send wrong or stale content |
| `KS-SUBSTITUTION` | A problem with grocery substitutions |
| `KS-WEIGHT` | A problem with deficit rules, targets or trend evaluation |
| `KS-HOUSEHOLD(id)` | One household is affected, including after a serious-reaction report |

Activating or releasing a switch is an audited admin action with a reason. If switch state cannot be read, the gate treats every switch as active. Tests: T-SAF-037, T-OPS-001.

## 6. Recipe and ingredient revocation

1. Mark the recipe version, ingredient version or instruction template version `revoked`, with a reason and the incident ID. This is done by a curator action that is audited; revocation, unlike approval, does not wait for a second approver.
2. In the same transaction: every recommendation that references the revoked version is invalidated, and cancellation jobs for queued deliveries are enqueued (ADR-0005).
3. From then on the delivery gate refuses the content on every surface (`DLV_REVOKED`), and candidate retrieval no longer returns it.
4. Dependent recipe versions (those using a revoked ingredient version) are flagged and cannot be candidates until a corrected version is reviewed and approved.
5. A corrected version is a new version that goes through the full review. Revoked versions are never edited or reinstated in place.

Rules and policies are corrected the same way: retire the rule version or policy version; everything that depended on it is invalidated.

Tests: T-OPS-002, T-SAF-035, T-SAF-036.

## 7. Affected-household lookup

Input: a recipe version, ingredient version, instruction template version, rule version, policy version, engine version, AI prompt version or time window.

Output: every household that was **shown or sent** a recommendation depending on that input, with recommendation IDs, publication times, delivery history (surface and time) and whether the meal date is past or future.

The lookup reads `validation_records`, `recommendation_versions` and delivery history, which hold exact version references. It is run under the restricted incident path and its use is audited. Its result contains household references, not health details.

Limits to state honestly in any notice: the lookup shows what the app delivered. It cannot show whether a family cooked or ate the meal, or whether a plan was seen offline, printed or shared.

Test: T-OPS-002.

## 8. Queued-delivery cancellation and user notification

**Cancellation.** Queued notifications and scheduled jobs for invalidated recommendations are cancelled by jobs enqueued in the revoking transaction. Independently, every delivery job re-runs the delivery gate before sending, so a job that escaped cancellation still sends nothing. Tests: T-OPS-003, T-SAF-023.

**User notification.**

| Item | Rule |
|---|---|
| Who | Households returned by the lookup; for privacy incidents, the individuals whose data was involved |
| How | In-app notice on next open, plus email or push where the user allows it. A safety notice is not marketing; whether it may override a notification pause is a question for counsel |
| Content | What happened in plain words, which meal or plan is affected, what to do now, how to reach a person. No speculation about cause, no medical advice beyond reviewed wording, no blame |
| Wording | From templates reviewed in advance by counsel and the relevant clinical adviser. Templates do not exist yet; drafting them is a backlog item |
| Privacy | A notice sent to a household must not reveal one member's private information to another. Lock-screen text stays generic |
| Record | Each notice, its version, recipients and delivery result are recorded |
| Regulators, insurer, others | As counsel advises. Engineering does not decide these duties |

Test: T-OPS-004.

## 9. Evidence preservation

Preserve before fixing:

- The incident record and the original report, as received.
- For each recommendation involved: recommendation ID, time, exact input and version references, input digest, AI model and prompt version, rule and policy versions, validation outcomes and reason codes, warning and notice versions shown, confirmations, later changes, delivery history.
- Relevant audit events (profile edits, admin and curator actions, switch changes).
- Application and job logs for the window (these contain no health data by design).
- The code version deployed and the configuration in force.

How:

- Records are append-only for runtime roles; nothing is deleted or overwritten during an incident. Revocation adds a status; it does not remove the version.
- Export a snapshot of the above to restricted, encrypted storage, with a hash of the export recorded in the incident record.
- Scheduled deletion jobs that would remove relevant records are paused for the affected scope. **Legal holds, and how they interact with user deletion requests and retention limits, require counsel review.**
- Keep health data to the minimum needed. Do not copy health profiles into tickets, chat tools or email.
- Check that the decision can be reproduced from the record (T-OPS-007).

## 10. Serious allergic reaction: in-app flow

The MVP excludes households with known or suspected allergies, so a reaction report means either an undeclared or new allergy, a failed control, or food outside the app's plan. It is handled as SEV-1 until shown otherwise.

**Entry points.** A "Report a reaction or safety problem" action reachable from Today, the meal view, cooking mode and chat. In chat, a message that appears to describe a reaction is not answered conversationally: the chat stops and shows the same flow. The detection wording list for chat needs specialist review; it supplements the report button and is not relied on.

**Flow.**

1. **Stop the normal workflow.** The current screen is replaced. No recipe, plan, chat reply or suggestion is shown alongside.
2. **Show the emergency guidance screen** before asking for any details.

   > **Wording pending specialist review — do not ship this text.**
   > Draft, based only on the requirement in CLAUDE.md:
   > "If someone may be having a serious allergic reaction: use prescribed epinephrine promptly if indicated, and call 911 (in the US). Do not wait. This app cannot diagnose a reaction and is not a substitute for emergency care."

   The exact wording, the list of signs (if any are shown), the order of the two actions, and any follow-up advice must be written or approved by an allergy specialist from a recognized emergency protocol (source S-EMERG in [RULES.md](../science/RULES.md), to obtain), and reviewed by counsel. The screen shows a "Call 911" control that opens the phone dialler. The app does not diagnose, does not grade severity, does not ask questions before showing the guidance, and does not suggest waiting or home remedies.
3. **Pause automation for the household** (`KS-HOUSEHOLD(id)`): no new recommendations, no deliveries. Manual organization stays available.
4. **Open an incident record** automatically (SEV-1), linked to the household's current and recent recommendations.
5. **Later, and only if the user chooses:** a short optional form (which meal, when, anything else they want to say). Free text is stored in the restricted incident record, not in ordinary tables and never in analytics.
6. **Safety profile.** The affected diner's allergy status is set to `SUSPECTED` pending the adult's or guardian's own confirmation, which keeps the household ineligible for automation under the binding MVP policy. The app does not lift this on its own; the adult or guardian edits the profile through the normal authenticated flow. Whether the app may set `SUSPECTED` automatically, or must ask, is a question for the allergy specialist and counsel.
7. **Follow-up contact** from a person, with wording reviewed by counsel. No admission, no diagnosis, no advice beyond the reviewed text.

The flow must work when the rest of the system is degraded: the guidance screen is static content bundled with the app and shown even offline; filing the report is queued if the server is unreachable.

Test: T-SAF-027. Hazard: H-032.

A reported foodborne illness or other health problem uses the same report entry and incident record, without the epinephrine guidance; its wording also needs review.

## 11. Recovery

1. Root cause identified and fixed through the reviewed path; new tests added that fail without the fix.
2. Full safety suite green.
3. For SEV-1 and for any change to rules, mappings or safety code: independent human review of the fix (AS-24).
4. Affected plans are re-planned from current data; nothing invalidated is restored.
5. Switches released by the incident lead, narrowest first, with gate metrics watched afterwards.
6. Secrets rotated if a credential may have been exposed.

## 12. Post-incident review

Within a set period after closure (length TBD), a written review with no blame:

- Timeline; how it was detected; how long exposure lasted.
- Who was affected and what they were told.
- Root cause and contributing causes.
- Which controls worked, which failed, which were missing.
- Updates needed to [HAZARD_REGISTER.md](HAZARD_REGISTER.md) (new or re-rated hazards), [TEST_MATRIX.md](TEST_MATRIX.md), [THREAT_MODEL.md](../security/THREAT_MODEL.md), rules, recipes and this document.
- Actions with owners and dates, tracked in [BACKLOG.md](../BACKLOG.md).

For SEV-1 the review is shared with the relevant clinical adviser and counsel, and release gates are re-checked before automation resumes for all households.

## 13. Drills

| Drill | What is rehearsed | When | Test ID |
|---|---|---|---|
| Emergency shutdown and recovery | Activate `KS-ALL` from the runbook; confirm every surface blocks; release; confirm normal operation; record times | Before private beta; then on a regular schedule (interval TBD) and after major changes to the gate | T-OPS-005 |
| Revocation and lookup | Revoke a synthetic recipe version; run the affected-household lookup; confirm cancellation and notice | Before private beta | T-OPS-002, T-OPS-003, T-OPS-004 |
| Backup and restore | Restore to a clean environment; verify data and re-apply the deletion log | Before private beta; then regularly | T-OPS-006, T-PRV-006 |
| Reaction report walk-through | Run the in-app flow end to end on staging with synthetic data | Before private beta | T-SAF-027 |
| Credential rotation | Rotate each database role credential and provider key | Before private beta | — (procedure check, recorded in the release register) |

Each drill leaves a dated record: who ran it, what happened, how long it took, what failed and what was changed. A drill that was not recorded did not happen.

## 14. Open items for review

| Item | Reviewer |
|---|---|
| Emergency guidance wording and reaction-report flow | Allergy specialist; counsel |
| Notification duties, timelines and templates (users, regulators, insurer) | Counsel; insurance broker |
| Retention of incident, audit and safety records; legal holds; interaction with deletion requests | Counsel |
| Response-time targets and out-of-hours cover | Founder; counsel; insurer |
| Whether a safety notice may override a notification pause | Counsel |
| Whether the app may set `SUSPECTED` automatically after a report | Allergy specialist; counsel |
| Backup incident contact | Founder |
