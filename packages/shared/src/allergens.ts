/**
 * The nine US major food allergens (FALCPA as amended by the FASTER Act), as stable IDs.
 * Labels are display text only. Specific species and individual tree nuts are modelled in the
 * ingredient ontology (Milestone 2); "tree_nuts" here means the person reported a tree nut allergy.
 * Source and review status: docs/science/DATA_PROVENANCE.md; not yet specialist-reviewed (AS-24).
 */
export const US_MAJOR_ALLERGENS = [
  { id: 'milk', label: 'Milk' },
  { id: 'egg', label: 'Eggs' },
  { id: 'fish', label: 'Fish' },
  { id: 'crustacean_shellfish', label: 'Crustacean shellfish' },
  { id: 'tree_nuts', label: 'Tree nuts' },
  { id: 'peanut', label: 'Peanuts' },
  { id: 'wheat', label: 'Wheat' },
  { id: 'soy', label: 'Soy' },
  { id: 'sesame', label: 'Sesame' },
] as const;

export type UsMajorAllergenId = (typeof US_MAJOR_ALLERGENS)[number]['id'];

export const US_MAJOR_ALLERGEN_IDS: readonly UsMajorAllergenId[] = US_MAJOR_ALLERGENS.map(
  (a) => a.id,
);

export function isUsMajorAllergenId(value: string): value is UsMajorAllergenId {
  return (US_MAJOR_ALLERGEN_IDS as readonly string[]).includes(value);
}

/**
 * Declarations that stay unresolved (never mapped to specific allergens automatically).
 * "General nut allergy" is not equivalent to peanut or to all tree nuts.
 */
export const AMBIGUOUS_DECLARATIONS = [
  { id: 'nuts_unspecified', label: 'A nut allergy, not sure which nuts' },
  { id: 'shellfish_unspecified', label: 'A shellfish allergy, not sure which kinds' },
  { id: 'other_unsure', label: 'Something else, not sure what' },
] as const;

export type AmbiguousDeclarationId = (typeof AMBIGUOUS_DECLARATIONS)[number]['id'];

export function isAmbiguousDeclarationId(value: string): value is AmbiguousDeclarationId {
  return AMBIGUOUS_DECLARATIONS.some((a) => a.id === value);
}
