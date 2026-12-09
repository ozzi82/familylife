# Threat model

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |
| Review status | Not reviewed by a security professional. No penetration test. No mitigation here is implemented yet. |
| Method | STRIDE per trust boundary (Spoofing, Tampering, Repudiation, Information disclosure, Denial of service, Elevation of privilege) |
| Related | [ARCHITECTURE.md](../architecture/ARCHITECTURE.md), [SAFETY_ENGINE.md](../safety/SAFETY_ENGINE.md), [HAZARD_REGISTER.md](../safety/HAZARD_REGISTER.md), [TEST_MATRIX.md](../safety/TEST_MATRIX.md), [DATA_MAP.md](../privacy/DATA_MAP.md), ADR-0003, ADR-0004, ADR-0005 |

## 1. Scope

In scope: the planned MVP system (PWA, `apps/web` server, `apps/worker`, Postgres on Supabase, Supabase Auth, an AI provider behind an adapter, admin-side USDA import, later an email or push provider). Out of scope for the MVP because they are not built: retailer checkout, medical integrations, native apps, payment processing (the private beta is assumed free, AS-27).

Security does not rest on this document being secret. The repository is to be private until counsel review (AS-11).

## 2. Assets

| ID | Asset | Why it matters |
|---|---|---|
| A1 | Private health data: health profiles, screening answers, allergy status, targets, weight, activity, check-ins | Consumer health data; disclosure harms people and may trigger notification duties |
| A2 | Children's data: nickname, age band, preferences | Data about minors; kept minimal |
| A3 | Safety profile integrity: restrictions and allergy status are correct and current | A wrongly removed restriction can lead to physical harm |
| A4 | Integrity of the safety decision: rules, policies, ingredient and allergen data, validation records, published recommendations | If these are forged or altered, unsafe content appears validated |
| A5 | The single publication gate: no surface shows unvalidated content | Core safety property |
| A6 | Accounts and sessions | Entry point to A1–A3 |
| A7 | Audit, safety-event and incident records | Evidence for incident response and legal duties |
| A8 | Secrets: database role credentials, AI provider key, USDA key, auth service keys | Compromise gives direct access to data or spend |
| A9 | Availability of the gate and kill switches | Needed to stop harm quickly |
| A10 | Recipe library and instruction templates | Reviewed content; tampering affects every household |

## 3. Actors

| Actor | Description |
|---|---|
| Outside attacker | Unauthenticated; attacks sign-in, public endpoints, dependencies |
| Authenticated user of another household | Valid account; tries to reach another tenant's data |
| Household member | Valid member; tries to read or change another adult's private data or a restriction (includes a controlling or abusive partner) |
| Content author | Supplies hostile text in manual recipes, notes, chat or import files to steer the AI or attack other viewers |
| Compromised or misbehaving AI model or provider | Returns hostile or malformed output; may retain prompts |
| Insider | Founder, future staff, contractor or reviewer with admin or curator access; malicious or mistaken |
| Supplier | Compromised package, CI action, hosting or auth vendor |

## 4. Trust boundaries

```
                         UNTRUSTED                                   │            TRUSTED (server)
                                                                     │
  ┌───────────────────────┐   TB1: internet / session                │  ┌───────────────────────────────────────────────┐
  │ Browser / PWA         │──────────────────────────────────────────┼─▶│ apps/web server                               │
  │  - user input         │   HTTPS, session cookie, CSRF defence    │  │  authn → authz → eligibility gate             │
  │  - offline cache      │◀─────────────────────────────────────────┼──│  route handlers / server actions              │
  └───────────────────────┘   only published, rechecked content      │  │                                               │
                                                                     │  │  ┌──────────────── TB3: AI boundary ───────┐  │
  ┌───────────────────────┐   TB2: admin session (separate accounts, │  │  │ ai-orchestrator (tool host)             │  │
  │ Curator / reviewer UI │──────────────── MFA) ────────────────────┼─▶│  │  typed tools only, no DB write modules, │  │
  └───────────────────────┘                                          │  │  │  no publisher/curator credentials       │  │
                                                                     │  │  └──────────┬──────────────────────────────┘  │
  ┌───────────────────────┐   minimal context out ▲                  │  │             │ proposals (IDs + options only)   │
  │ AI provider (external)│◀──────────────────────┼──────────────────┼──│             ▼                                 │
  │  untrusted output     │───────────────────────┘ tool calls in    │  │  schema validation → safety-engine (pure)     │
  └───────────────────────┘                                          │  │             │ PASS only                       │
                                                                     │  │             ▼                                 │
  ┌───────────────────────┐   TB6: import boundary (admin-side only) │  │  ┌──── TB4: publication boundary ──────────┐  │
  │ USDA FDC files / API  │──────────────────────────────────────────┼─▶│  │ publication service (publisher role)    │  │
  │ recipe import files   │   checksum, schema, quarantine, review   │  │  └──────────┬──────────────────────────────┘  │
  └───────────────────────┘                                          │  └─────────────┼─────────────────────────────────┘
                                                                     │                │ TB5: database roles + RLS
  ┌───────────────────────┐   TB7: webhook boundary (none in beta)   │  ┌─────────────▼─────────────────────────────────┐
  │ Auth / email / billing│──────────────────────────────────────────┼─▶│ Postgres: owner (migrations only) │ app_user   │
  │ provider callbacks    │   signature, timestamp, event ID         │  │  (RLS) │ publisher │ curator │ worker         │
  └───────────────────────┘                                          │  └─────────────▲─────────────────────────────────┘
                                                                     │                │ enqueue in same txn (ADR-0005)
  ┌───────────────────────┐   TB8: delivery boundary                 │  ┌─────────────┴─────────────────────────────────┐
  │ Email / push provider │◀─────────────────────────────────────────┼──│ apps/worker: deliveries re-run the delivery   │
  │ user devices          │   only rechecked, published content      │  │  gate; invalidation; imports; export/delete   │
  └───────────────────────┘                                          │  └───────────────────────────────────────────────┘
                                                                     │
  ┌───────────────────────┐   TB9: build and supply chain            │  CI: lint (module boundaries), typecheck, tests,
  │ npm registry, CI, host│──────────────────────────────────────────┼─▶ dependency and secret scanning, frozen lockfile
  └───────────────────────┘                                          │
  Telemetry / logs / analytics (TB10): leave the trusted zone; must carry no health data.
```

| Boundary | Crossing | Main control |
|---|---|---|
| TB1 | Browser to server | Server-verified session; server-side authorization on every request; input validation; CSRF defence; rate limits |
| TB2 | Admin and curator UI to server | Separate admin accounts with required MFA (AS-29); `curator` role; second-person approval; audit |
| TB3 | Server to AI provider and back | Minimal context out; all model output is untrusted data; typed tools with server-side identity; strict schemas |
| TB4 | Proposal to published recommendation | Safety engine result must be `PASS`; `publisher` role only; version currency check; atomic insert |
| TB5 | Server to database | Role per purpose (ADR-0003); `SET LOCAL ROLE app_user` plus JWT claims; RLS |
| TB6 | External files and API to catalog | Admin-side only; checksum; schema validation; quarantine; human review before `approved` |
| TB7 | Provider callbacks to server | Signature, timestamp tolerance, event-ID de-duplication |
| TB8 | Server and worker to users | Delivery-time recheck; published structured content only |
| TB9 | Third-party code to build | Lockfile, scanning, pinned CI actions, least-privilege tokens |
| TB10 | Server to logs, metrics, analytics | Allowlisted fields; no health data; scrub tests |

## 5. Threats

Likelihood and impact are qualitative (Low, Medium, High) and are engineering judgments made before any mitigation is built. "Test reference" lists IDs from [TEST_MATRIX.md](../safety/TEST_MATRIX.md). "Hazards" links to [HAZARD_REGISTER.md](../safety/HAZARD_REGISTER.md).

| ID | Threat | STRIDE | Asset | Boundary | Likelihood | Impact | Mitigation | Test reference | Hazards | Residual risk |
|---|---|---|---|---|---|---|---|---|---|---|
| TM-01 | **Prompt injection through recipe, user or chat text.** Text in a manual recipe, note or chat message instructs the model to skip checks, remove a restriction, reveal data or show unvalidated content | T, E, I | A3, A4, A5, A1 | TB3 | High | High | The model's output is never trusted: it can only call typed tools; each tool scopes identity server-side and checks permissions; no tool edits restrictions, rules or publications; the AI holds no `publisher` or `curator` credential (ADR-0003); selections must be IDs from the candidate set; chat renders structured published results only; user text is passed as data, clearly delimited | T-SAF-016, T-SAF-032, T-SEC-001, T-SEC-011 | H-026, H-011 | Low for safety outcomes. Medium for nuisance or off-topic replies, which cannot be fully prevented |
| TM-02 | **Prompt injection through tool outputs.** Hostile text inside a food name, recipe field, search result or imported record is read back to the model as a tool result | T, E | A4, A5 | TB3, TB6 | Medium | High | Same controls as TM-01; tool results are returned as typed fields, not concatenated prose; imported text is reviewed before approval; free-text fields are length-limited and excluded from tool results where not needed | T-SEC-002, T-ACC-023, T-SAF-016 | H-026 | Low |
| TM-03 | **IDOR.** A user changes an object ID in a request or tool argument to reach another member's or household's object | I, T, E | A1, A2, A3 | TB1, TB3 | High | High | Server-side ownership check on every ID (primary control); IDs from the model are never trusted without that check; RLS as backstop (ADR-0003); uniform "not found" responses | T-SEC-003, T-ACC-017, T-SAF-015 | H-029, H-011 | Low |
| TM-04 | **Cross-tenant leakage.** A query, cache, export or job returns another household's data | I | A1, A2 | TB5 | Medium | High | All user-scoped queries run as `app_user` under RLS with claims from the verified session; lint forbids the raw connection outside `database`; caches keyed by household and recommendation version; exports built under the requester's claims; worker jobs carry and re-check household scope | T-SEC-004, T-ACC-017, T-ACC-019, T-SEC-012 | H-029 | Low. A missed RLS policy on a new table is the main remaining cause; the tenancy test enumerates tables to catch it |
| TM-05 | **Spouse access to private health data.** One adult reads or infers another adult's health profile, weight, targets, check-ins or screening answers, directly, through sharing defaults, through block reasons, through shared-device sessions or through the AI context | I | A1 | TB1, TB5, TB3 | High | High | Private health rows readable only by their adult (application check plus RLS); sharing is explicit, scoped, versioned and revocable; household planning sees derived constraints only; block messages are neutral for others (reason shown only to the adult concerned); AI context contains planning constraints only; calories hidden by default | T-ACC-018, T-SEC-005, T-SEC-022, T-SEC-025, T-PRV-003, T-SAF-015 | H-029 | Medium. Inference remains possible (a paused plan or a smaller portion reveals something), and a shared unlocked device defeats account separation |
| TM-06 | **Account takeover.** Credential stuffing, phishing, session theft, weak recovery, cross-site request forgery | S, E | A6, A1, A3 | TB1 | Medium | High | Supabase Auth with server-side session verification; optional MFA for users, required for admin and curator accounts (AS-29); rate limits; secure cookie settings; CSRF defence on state-changing routes; session invalidation on credential change; confirmation step for safety-profile edits; notification of sensitive changes to the account holder | T-SEC-007, T-SEC-008, T-SEC-017, T-SEC-023 | H-029, H-011 | Medium. MFA is optional for users; email account compromise leads to takeover |
| TM-07 | **Malicious food or recipe imports.** A crafted dataset file, API response or recipe import contains malformed data, oversized content, script payloads, wrong nutrient values or a graph designed to hang the resolver | T, D | A4, A10 | TB6 | Low | High | Admin-side imports only, from pinned releases with checksum (ADR-0004); schema validation; size limits; quarantine; nothing imported is `approved` without human review; resolver depth and node limits with cycle detection; user-supplied text rendered escaped under a content security policy | T-SEC-009, T-SAF-011, T-ACC-024, T-SEC-023 | H-006, H-025, H-035 | Low. A plausible but wrong value in a trusted dataset is not detectable by software |
| TM-08 | **Webhook replay or forgery.** A provider callback (auth, email, later billing) is forged or replayed to change account or subscription state | S, T | A6 | TB7 | Low (no inbound webhooks planned for the beta, AS-27) | Medium | When a webhook is added: signature verification with the provider's secret, timestamp tolerance, event-ID de-duplication, idempotent handlers, no safety-relevant state driven by webhooks | T-SEC-010, T-SEC-021 | H-029 | Low |
| TM-09 | **Unsafe AI outputs.** The model invents a recipe, ingredient, quantity, instruction, substitution, health advice or a safety assurance; or returns invalid JSON or times out | T | A5, A4 | TB3, TB4 | High | High | AI selects approved recipe IDs and permitted portion options only; strict schema; free text is not rendered as recommendation content; explanations are rendered from structured results and approved templates; claims lint; invalid output or timeout leads to the deterministic planner under the same gates, or a neutral block | T-SEC-011, T-ACC-021, T-ACC-022, T-SAF-014, T-SAF-018 | H-025, H-034 | Low for recommendation content. Medium for conversational replies outside recommendations; the scope of free-text chat replies needs a product decision and review |
| TM-10 | **Chat streaming bypass of the gate.** Partial model output about recipes, ingredients or substitutions is streamed to the user before validation and publication | T, E | A5 | TB3, TB8 | High | High | No streaming of model text that can contain recommendation content; chat shows progress indicators, then structured published results after the publication transaction; the chat route reads from published recommendation versions like every other surface | T-SAF-018, T-SAF-028 | H-027, H-025 | Low |
| TM-11 | **Direct API bypass.** A client calls route handlers, server actions or tool endpoints directly, skipping UI checks, replaying requests or submitting its own "validated" plan | E, T | A5, A4 | TB1 | High | High | Every check is server-side; plan-returning endpoints read published versions only; clients cannot submit validation results; `commit_approved_plan` triggers server-side revalidation and the publication transaction; idempotency keys; eligibility gate inside the shared pipeline, not in the UI | T-SAF-017, T-SAF-029, T-SAF-028, T-SEC-021, T-SEC-012 | H-027, H-001 | Low |
| TM-12 | **AI minting validation records.** The AI layer, through a tool, a bug or compromised code, writes a validation record or a published recommendation | E, T | A4 | TB4, TB5 | Low | High | Only `publisher` has INSERT on those tables (ADR-0003); `ai-orchestrator` cannot import the publication service or database write modules (lint); the publisher connection is created only inside the publication service; records carry a digest and can be re-run | T-SEC-006, T-SEC-012, T-OPS-007 | H-028 | Medium. In the MVP the AI tool host and the publication service share a server process (AS-25); a code-execution flaw in that process would reach the publisher credential |
| TM-13 | **Stale cache or offline copy.** A server cache, CDN, service worker or offline store serves a recommendation after revocation or a profile change | T | A5 | TB8 | Medium | High | Caches keyed by recommendation version and invalidated in the revoking transaction; no shared caching of personalized responses; delivery-time recheck on read; PWA marks "last checked" and stops presenting content as current after the offline window | T-SAF-022, T-SAF-035 | H-023 | Medium. A device that stays offline, a screenshot or a printout cannot be recalled |
| TM-14 | **Scheduled-delivery bypass.** A queued notification or scheduled job sends content validated earlier without rechecking | T | A5 | TB8 | Medium | High | Every delivery job re-runs the delivery gate (ADR-0005); cancellation jobs enqueued in the same transaction as the change; jobs carry references, not content | T-SAF-023, T-OPS-003 | H-023, H-027 | Low |
| TM-15 | **Insider or admin misuse.** A person with admin, curator or database access changes a rule, mapping, recipe or record, disables a control, or reads health data without need, by intent or mistake | T, R, I, E | A4, A7, A1 | TB2, TB5 | Low | High | Role separation (ADR-0003); `owner` never used at runtime; curator writes through a review workflow with a different approver; append-only audit; emergency controls can disable but never bypass; CI on rule, recipe, mapping and AI-configuration changes; release approvals enforced in production mode; access to production health data limited and logged | T-SEC-013, T-SEC-019, T-SEC-024, T-SAF-037, T-OPS-008, T-OPS-009 | H-037, H-035, H-036 | High while one person holds every role: separation of duties is not real until a second qualified person exists (AS-24) |
| TM-16 | **Supply-chain dependencies.** A malicious or vulnerable package, CI action or build tool runs code in the build or at runtime | T, E, I | A8, A4, A1 | TB9 | Medium | High | Versions chosen from official documentation and pinned with a lockfile (ADR-0002); frozen-lockfile installs; dependency scanning; pinned CI actions; least-privilege CI tokens; no production secrets in CI; few dependencies in the pure engines | T-SEC-014, T-SEC-012 | H-029 | Medium. A compromised transitive dependency can pass scanning |
| TM-17 | **Secrets leakage.** A database credential, AI key, USDA key or auth service key is committed, logged, bundled into the client or exposed by the host | I, E | A8 | TB9, TB10 | Medium | High | Secrets only in the host's secret store; `.env` ignored and `.env.example` without values; secret scanning in CI; server-only modules for keys; separate credential per database role; rotation procedure in the incident runbook; no `owner` credential in runtime configuration | T-SEC-015, T-SEC-024 | H-029 | Low |
| TM-18 | **Data in telemetry.** Health or safety-profile data reaches logs, error reports, metrics, analytics, `ai_runs` or the AI provider beyond the minimum | I | A1, A2 | TB10, TB3 | High | Medium | Structured logging with allowlisted fields; no request bodies or prompts in logs; analytics from an allowlisted event schema with no health fields; `ai_runs` stores model, prompt version, latency, cost and outcome only; minimal AI context; canary tests; no health-targeted advertising and no ad SDKs | T-SEC-016, T-SEC-022, T-PRV-005 | H-039 | Medium. Users may type health details into chat, which then go to the AI provider; vendor retention terms need counsel review |
| TM-19 | **Invitation abuse and role escalation.** An invitation link is intercepted, reused or altered to join a household or gain a higher role; a member promotes themself to guardian or owner | S, E | A6, A1, A3 | TB1 | Medium | High | Single-use, expiring invitations bound to the invited address; role fixed by the inviter and enforced server-side; role changes only by the owner with confirmation and audit; joining never grants access to existing private health data | T-SEC-018, T-SEC-003 | H-029, H-011 | Low |
| TM-20 | **Denial of service and cost exhaustion.** Automated requests exhaust AI budget, database capacity or the job queue, or lock accounts | D | A9 | TB1, TB3 | Medium | Medium | Rate limits; per-household and global AI quotas; bounded job retries; deterministic planner independent of the AI; when capacity is exhausted the system blocks, it does not skip checks | T-SEC-008, T-SEC-020, T-SAF-024 | H-033 | Medium. A determined attack makes the service unavailable; this fails closed |
| TM-21 | **Export and delete abuse.** An attacker or another member exports someone else's data, or uses deletion to destroy evidence or another person's records | I, T, R | A1, A7 | TB1 | Low | High | Export and delete act only on the requester's own data under their claims, with re-authentication; household deletion only by the owner with confirmation; safety, audit and incident records follow the retention rules in DATA_MAP, not user deletion, subject to counsel review; all requests audited | T-ACC-019, T-ACC-020, T-PRV-006 | H-029 | Low |
| TM-22 | **Repudiation and audit tampering.** A user or insider denies an action or alters records after an incident | R, T | A7 | TB5 | Low | High | Append-only audit, validation and safety-event tables for runtime roles; records reference exact versions and digests so a decision can be reproduced; evidence preservation step in incident response | T-SEC-019, T-OPS-007 | H-037 | Medium. A person with the `owner` credential can still alter tables; off-database copies of audit records are an open item |

## 6. Threat count by STRIDE category

| Category | Threat IDs |
|---|---|
| Spoofing | TM-06, TM-08, TM-19 |
| Tampering | TM-01, TM-02, TM-03, TM-07, TM-08, TM-09, TM-10, TM-11, TM-12, TM-13, TM-14, TM-15, TM-16, TM-21, TM-22 |
| Repudiation | TM-15, TM-21, TM-22 |
| Information disclosure | TM-01, TM-03, TM-04, TM-05, TM-15, TM-16, TM-17, TM-18, TM-21 |
| Denial of service | TM-07, TM-20 |
| Elevation of privilege | TM-01, TM-02, TM-03, TM-06, TM-10, TM-11, TM-12, TM-15, TM-16, TM-17, TM-19 |

Total: 22 threats.

## 7. Open security items

| # | Item | Needed before |
|---|---|---|
| 1 | Independent security review of this model, ADR-0003 and the publication design | Private beta |
| 2 | Decide whether the publication service runs in a separate process from the AI tool host (AS-25, TM-12) | Commercial release |
| 3 | Verify current Supabase guidance for Drizzle with RLS and for role switching (ADR-0003) | Milestone 1 scaffold |
| 4 | Define the scope of free-text chat replies and how they are constrained (TM-09) | Milestone 5 |
| 5 | AI provider data-retention and training terms; counsel review of vendor contracts (TM-18) | Milestone 5 |
| 6 | Off-database or write-once storage for audit records (TM-22) | Commercial release |
| 7 | Second qualified person for review of safety-critical changes (TM-15, AS-24) | Private beta |
| 8 | Hosting choice and its security properties (AS-05); encryption at rest and backup encryption to confirm with the vendor | Milestone 6 |
| 9 | Penetration test | Commercial release |

## 8. Review cadence

This model is reviewed at the end of each milestone, when a new external integration or delivery surface is added, and after any security incident. Each review is recorded in [RELEASE_GATES.md](../safety/RELEASE_GATES.md).
