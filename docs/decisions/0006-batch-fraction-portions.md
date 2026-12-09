# 0006 — Portions as batch fractions with estimated grams

**Status:** Proposed (2026-12-09)

## Context
CLAUDE.md allocates mixed-dish nutrients by served mass relative to cooked batch mass. Most households will not weigh a cooked batch.

## Decision
- Portions are stored as a fraction of the batch plus estimated served grams derived from reviewed yield factors.
- The UI shows practical units ("1/6 of the pan", "about 1¼ cups") in imperial or metric.
- An optional measured batch weight replaces the estimate when entered.
- Nutrient values derived from estimated yields carry an `estimated` quality flag shown to the user.
- Conservation check: the sum of all diners' fractions plus leftovers equals 1 within documented tolerance.

## Consequences
Usable in real kitchens; uncertainty stays explicit instead of hidden.
