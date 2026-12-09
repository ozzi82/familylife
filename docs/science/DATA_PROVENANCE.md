# Data provenance model

| Field | Value |
|---|---|
| Status | Draft v0.1, Milestone 0 |
| Last updated | 2026-12-09 |

Every number the app shows (a nutrient amount, a target, a portion, a shopping quantity) must trace back to a source record, a version and a calculation. If it cannot, the value is shown as missing or estimated, never invented.

## 1. Source records

`food_sources` / `scientific_sources`:

| Field | Meaning |
|---|---|
| `id` | Canonical source ID |
| `kind` | `usda_fdc_dataset`, `dri_table`, `dga`, `curated_package_sizes`, `reviewed_yield_factor`, `manual_review` … |
| `title`, `publisher`, `url` | Where it came from |
| `version` / `release` | Dataset release or document edition |
| `retrieved_at`, `checksum` | When imported, file hash |
| `licence_note` | Terms as verified (or "not verified") |
| `verified_by`, `verified_at` | Person who checked applicability and version; null until done |

## 2. Food and nutrient values

- `food_nutrients` stores the amount **per 100 g of a stated basis**: `raw` or `cooked`, plus `edible_portion` = true.
- Fields: `food_item_id`, `nutrient_id`, `amount` (nullable), `unit`, `basis`, `source_id`, `source_record_ref` (for example an FDC ID), `data_quality` (`analytical`, `calculated`, `imputed`, `assumed`, `unknown`), `missing` (boolean, true means unknown, **not zero**).
- A zero amount is stored only when the source explicitly reports zero.

## 3. Calculation contract

```
nutrient_amount = edible_grams × nutrient_per_100g / 100
```
- Raw-to-cooked conversion uses a reviewed yield factor (`reviewed_yield_factor` source) and optional retention factors for nutrients affected by cooking.
- Mixed dish: batch nutrients are the sum of ingredient nutrients after yield and retention. A diner's portion is the batch nutrients × fraction of batch (ADR-0006).
- **Missingness propagates:** if any ingredient's value for a nutrient is missing, the recipe total for that nutrient is marked `incomplete`, with a list of the missing contributors. It is never summed as zero.
- Every calculation result carries `inputs_digest` (a hash of input versions) and `engine_version`.

## 4. Quality flags shown to users

| Flag | Meaning | UI |
|---|---|---|
| `measured` | From analytical source data | No marker |
| `estimated` | Uses yield or batch-fraction estimates | "≈" |
| `incomplete` | One or more contributors missing | "incomplete data" note; not used for target proximity scoring |
| `unknown` | No data | "—" |

## 5. Rules and targets

Each `nutrition_rules` row links to a `scientific_sources` row and carries version, population, units, rationale, status, reviewer and effective date (see [RULES.md](RULES.md)). Each `target_versions` row records the rule versions and inputs used to compute it.

## 6. Ingredient and recipe versions

- `ingredient_versions` are immutable; an edit creates a new version with `review_status` (`draft`, `in_review`, `approved`, `revoked`), reviewer and date.
- `recipe_versions` reference exact ingredient versions and an instruction template version.
- A change to an ingredient version flags dependent recipe versions for recalculation and revalidation; published recommendations that used it are invalidated.

## 7. Allergen evidence (model now, ingestion deferred)

`ingredient_allergen_evidence` rows record evidence state (`PRESENT`, `NO_KNOWN_PRESENCE`, `POSSIBLE_CROSS_CONTACT`, `UNKNOWN`, `CONFLICTING`), its source and a review status. Inherent presence (for example tahini contains sesame) is kept apart from product-specific composition and from cross-contact. Nutrient databases are never used as allergen evidence.

## 8. Audit

Every published recommendation stores references to all source, rule, recipe, ingredient, profile and prompt versions it used, so it can be reproduced exactly during incident review.
