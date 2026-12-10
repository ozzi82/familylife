# Open assumptions and unresolved questions

Reversible defaults chosen so work can continue. Each needs confirmation by the owner listed. Last updated 2026-12-09.

| ID | Assumption / question | Default chosen | Owner | Status |
|---|---|---|---|---|
| AS-01 | Adult weight-loss (deficit) features in MVP | Yes, kept in MVP (founder decision 2026-12-09); deficit rules ship to users only after RD review | Founder | Decided |
| AS-02 | Private beta recipe library size | 40–60 reviewed recipes; synthetic fixtures until reviewed (founder decision 2026-12-09) | Founder + RD | Decided |
| AS-03 | Dinner share of adult daily energy | Configurable; proposed default range 30–40%, unreviewed | RD | Open |
| AS-04 | Market and jurisdiction | United States only, English, US major allergen list | Founder + counsel | Open |
| AS-05 | Hosting | Supabase (Postgres + Auth) and a Node host for web/worker; not purchased | Founder | Open, no spend authorized |
| AS-06 | AI provider | Provider-independent adapter; default provider chosen at Milestone 5 | Founder | Open |
| AS-07 | Children's data | Nickname, age band, preferences only; no birth date, weight or height | Counsel (COPPA) | Open |
| AS-08 | Sex coefficient for energy equation | Separate optional private field, distinct from gender identity | RD + founder | Open |
| AS-09 | Package sizes for grocery rounding | Curated generic sizes table, labelled "typical" | Founder | Open |
| AS-10 | Recipe sourcing | Original recipes or written licences; no scraping | Counsel | Open |
| AS-11 | Repository visibility | Private until counsel review (founder decision 2026-12-09); founder makes the change | Founder | Decided |
| AS-12 | USDA data | Bulk import of pinned FDC releases (ADR-0004); licence/terms not yet verified | Engineering | Open |
| AS-13 | Scientific sources in CLAUDE.md | Starting references only; none verified for version or applicability yet | RD + engineering | Open |
| AS-14 | Product name | "NourishFamily AI" is a working name; trademark not checked | Founder + counsel | Open |
| AS-15 | Legal entity, insurance, work authorization | Not yet established; launch gates | Founder + counsel + broker | Open |
| AS-16 | Allergy infrastructure depth for beta | Gates, ingredient graph, major allergen IDs and blocking tests now; formulations, cross-contact and recall feeds deferred (founder decision 2026-12-09) | Founder | Decided |
| AS-17 | Declared intolerance, celiac disease or other medically motivated food restriction | Stored separately from allergy and from preference; blocks automation for that diner set in the beta (fail closed) until a specialist reviews a narrower policy | RD + allergy specialist | Open |
| AS-18 | Boundary between adult and minor (own account, consent, deficit eligibility) | Working default: under 18 is a minor; any upper age or other limit for the deficit feature is TBD. Unreviewed | Counsel + RD | Open |
| AS-19 | Supported age bands for dependents | Restricted until a pediatric rule on age suitability is approved; the youngest supported band is TBD by the pediatric reviewer; unsupported bands block automation | Pediatric reviewer | Open |
| AS-20 | Safety-screening reconfirmation interval | Value TBD; until set, reconfirmation is required whenever the diner set or any restriction changes | Allergy specialist + RD | Open |
| AS-21 | Guests and other non-member diners | Not supported as diners in the beta; every intended diner must be a member or dependent profile with completed screening | Founder | Open |
| AS-22 | Milestone for check-ins, weight entries and the Progress tab (not assigned in CLAUDE.md or the PRD) | Trend and target engines in Milestone 3; Progress UI in Milestone 4 | Founder | Open |
| AS-23 | Test parameters for rules whose values are TBD | Tests use labelled synthetic fixture values that exist only in test code and are rejected in production mode; they are not clinical values | Engineering | Open |
| AS-24 | Independent human review of safety-critical changes while the founder works alone | An external qualified reviewer is needed; an AI code review does not count as independent human review | Founder | Open |
| AS-25 | Process boundary between the publication service and the AI tool host | Same server process in the MVP; separated by module-boundary lint, a separate `publisher` credential and database grants; decision on a separate process before commercial release. The worker may hold the `publisher` credential for scheduled plan generation | Engineering + security reviewer | Open |
| AS-26 | Engineering parameters: ingredient-graph depth and node limits, digest algorithm, offline window for cached plans | Configurable, part of the policy snapshot. Graph limits (depth 12, nodes 2000) and digest (SHA-256 over canonical JSON) chosen in ADR-0009; offline window at Milestone 4 | Engineering | Open (graph and digest proposed) |
| AS-27 | Payments during the private beta | Beta is free; no payment provider and no inbound webhooks; `subscriptions` table reserved | Founder | Open |
| AS-28 | Retention periods and legal bases in DATA_MAP.md | Placeholders only; counsel sets them | Counsel | Open |
| AS-29 | Admin and curator accounts | Separate from customer accounts, with MFA required | Engineering + security reviewer | Open |
| AS-30 | Severity, likelihood and residual-risk ratings in HAZARD_REGISTER.md | Engineering proposals; to be confirmed or changed by the clinical and security reviewers | RD + clinical + security reviewers | Open |
| AS-31 | Meaning of the `propose_recipe` AI tool named in CLAUDE.md | It selects approved recipe IDs from the candidate set; it does not create new recipes | Founder | Open |
| AS-32 | Incident lead | The founder, holding all incident roles until a team exists; a backup contact is required before the private beta | Founder | Open |
| AS-33 | Households per user | One household per user in the beta, enforced by `app.create_household`; a person in two households (for example shared custody) is out of scope until reviewed | Founder | Open |
| AS-34 | Household view of another adult's screening | Household planning sees allergen restrictions but not medical restriction kinds (diagnoses); a declared kind reaches the eligibility gate as `OTHER_MEDICAL`, which is all rule E12 needs. Other adults see only that a person's answers keep planning off, never why | Founder + privacy counsel | Open |
| AS-35 | Local demo policy snapshot | `policy-draft-2026-12-09`: no dependent age band supported (AS-19), reconfirmation interval unset (AS-20), no rule approved. Since migration 0004 the policy is the seeded `safety_policy_versions` row and kill switches are read from the `kill_switches` table on every evaluation. Households with children therefore always block, which is the intended fail-closed state | Engineering | Open |
| AS-36 | Local stand-in sign-in | Development only: made-up demo people, an HMAC-signed httpOnly cookie, enabled only with `AUTH_PROVIDER=local_stub`, `SAFETY_MODE=non_production` and a 32+ character secret; deployed containers pin `AUTH_PROVIDER=supabase`. Replaced by Supabase Auth (M1-13) | Engineering | Open |
| AS-37 | Publisher database login | A separate login `familylife_publisher` with only the `publisher` role, created by `db:deploy` when `PUBLISHER_DB_PASSWORD` is set. If it is not set, deploy skips it and nothing can be published (fail closed); staging keeps working | Engineering | Open |
| AS-38 | Invalidation granularity | Any profile, diner-set, preference or consent change invalidates every current recommendation of the household, not only meals that include the affected diner (more restrictive than SAFETY_ENGINE §9) | Engineering | Open |
| AS-39 | Allergen ontology rows | The nine US major allergen IDs are seeded as `draft`; ontology rows are maintained by migrations only until a reviewed admin workflow exists. While no allergen is approved, any diner allergen evaluates to unknown and blocks | Founder + allergy specialist | Open |
| AS-40 | Catalog guards and the migration role | Review and immutability triggers apply to every runtime role; the migration owner and superusers bypass them (used for seeding and tests). The owner credential is never present at runtime (ADR-0003) | Engineering + security reviewer | Open |

## Not verified (explicit)
No clinical rule, source URL, dataset version, legal requirement or insurance coverage in this repository has been verified yet. Anything that reads otherwise is an error.
