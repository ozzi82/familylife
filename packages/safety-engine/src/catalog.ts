/**
 * Immutable snapshots the engine reads (SAFETY_ENGINE.md §3–4). Built by the snapshot loader
 * from exact, versioned database rows; the engine never fetches anything itself.
 */
import type { EvidenceBasis, EvidenceState, ReviewStatus } from '@familylife/shared';

export interface IngredientComponentRef {
  ingredientVersionId: string;
  /** Grams per batch of the parent, when known. Must be a positive finite number if present. */
  quantityGrams: number | null;
  optional: boolean;
}

export interface IngredientVersionSnapshot {
  /** Immutable ingredient version ID. */
  id: string;
  /** Canonical ingredient ID shared by all versions (for example "ing:walnut"). */
  ingredientId: string;
  version: number;
  kind: 'leaf' | 'compound';
  reviewStatus: ReviewStatus;
  /** False for generic compounds whose actual composition is not reviewed (pesto, dressing). */
  compositionKnown: boolean;
  /** Reviewed categories used by exclusions (for example "meat", "mushroom"). */
  categories: readonly string[];
  /** Reference to a product formulation. Ingestion is deferred, so any reference blocks. */
  formulationRef: string | null;
  components: readonly IngredientComponentRef[];
}

export interface IngredientCatalogSnapshot {
  versions: Readonly<Record<string, IngredientVersionSnapshot>>;
}

export interface GraphLimits {
  maxDepth: number;
  maxNodes: number;
}

/** Engineering parameters, not clinical values (AS-26). Part of the policy snapshot. */
export const DEFAULT_GRAPH_LIMITS: GraphLimits = { maxDepth: 12, maxNodes: 2000 };

export interface AllergenOntologySnapshot {
  /** Approved allergen IDs only. */
  allergenIds: readonly string[];
  /** Reviewed alias text (normalized: lower case, single spaces) to allergen ID. */
  aliases: Readonly<Record<string, string>>;
  /** Reviewed "member of" relationships: child allergen ID to parent IDs (almond → tree_nuts). */
  memberOf: Readonly<Record<string, readonly string[]>>;
}

export interface AllergenEvidenceRow {
  id: string;
  version: string;
  ingredientVersionId: string;
  allergenId: string;
  basis: EvidenceBasis;
  state: EvidenceState;
  reviewStatus: ReviewStatus;
  stale: boolean;
}

export function normalizeAlias(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}
