# 0004 — Import USDA FoodData Central datasets instead of runtime API calls

**Status:** Proposed (2026-12-09)

## Context
CLAUDE.md plans server-side USDA API calls with caching and 429/outage handling. Validation records must bind to exact data versions. FDC also publishes full downloadable datasets.

## Decision
- Import pinned FDC dataset releases (initially Foundation Foods and SR Legacy; others evaluated later) into `food_items`, `food_nutrients`, `food_sources` with dataset name, release identifier, import date and file checksum.
- Plan-time calculations read only from our tables. Nothing user-facing depends on USDA availability.
- The FDC API (server-side key, never in the client) is used only in admin tooling to look up foods not yet imported; results go through the same provenance and review path.
- Updating to a new release is a reviewed migration that flags affected recipes for recalculation.

## Consequences
Exact provenance, reproducible calculations, no runtime outage path. Costs some import tooling.
*To verify before import:* current dataset names, release dates, licence/public-domain statement and API terms on fdc.nal.usda.gov. Not verified yet.
