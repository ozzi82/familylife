# 0009 — Validation input digest and ingredient-graph limits

**Status:** Proposed (2026-12-10). Safety-critical: needs independent review (AS-24).

## Context
SAFETY_ENGINE.md §7.1 binds every validation to an input digest, and §6.1 bounds the ingredient-graph resolver with depth and node limits. AS-26 left the digest algorithm and the limit values to Milestone 2.

## Decision
- **Digest:** SHA-256, lower-case hex, over a canonical JSON serialization of the whole `PlanValidationInput` except `now`. Canonical means object keys sorted at every level, `undefined` dropped, and non-finite numbers rejected (an input that cannot be serialized blocks with `SYS_EXCEPTION`). Diners are sorted by ID and evidence rows by their fields, so order does not change the digest. The digest includes the engine version, the household safety revision, the policy (with resolver limits), rules, ontology, catalog versions, evidence, kill-switch state, mode and portions.
- **Household safety revision:** a counter per household (`household_safety_state.revision`), bumped by triggers in the same transaction as any change to screenings, memberships, dependents, guardians, preferences or consents. It stands in for "every diner's profile version and the diner set" in the digest and in the publication currency check, and lets publication take one row lock (`app.lock_household_safety`) to serialize against profile changes.
- **Resolver limits:** `maxDepth` 12, `maxNodes` 2000, stored on the policy version row (`safety_policy_versions`). The engine refuses limits outside 1–64 and 1–100 000. These are engineering values, not clinical ones.
- **Re-validation at publication:** the publication service re-runs the engine itself and then compares re-read policy, rules, ontology, catalog and evidence with the validated snapshot by canonical JSON. It does not trust a result handed to it.

## Consequences
- Any change to a bound input changes the digest (tested in `validation.test.ts`), and any change committed after validation makes publication fail with `PUB_PROFILE_CHANGED` or `PUB_VERSION_STALE`.
- Invalidation on a profile change is household-wide rather than per meal. This is more restrictive than §9 requires and is simpler to verify.
- The digest is not a signature: it detects change, not forgery. Forgery is prevented by the database grants (only `publisher` inserts validation records) and by re-running the engine in the publication service.
