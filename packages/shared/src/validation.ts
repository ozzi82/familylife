/**
 * Validation and evidence types (SAFETY_ENGINE.md §3). Shared by the engine, the publication
 * service and the database layer.
 */
import { z } from 'zod';
import type { ReasonCode } from './reason-codes';

/** Evidence that an allergen is in an ingredient. Never "guaranteed free". */
export const EvidenceState = z.enum([
  'PRESENT',
  'NO_KNOWN_PRESENCE',
  'POSSIBLE_CROSS_CONTACT',
  'UNKNOWN',
  'CONFLICTING',
]);
export type EvidenceState = z.infer<typeof EvidenceState>;

/** Kept separate and never merged: inherent composition, a product's formulation, cross-contact. */
export const EvidenceBasis = z.enum(['INHERENT', 'PRODUCT_FORMULATION', 'CROSS_CONTACT']);
export type EvidenceBasis = z.infer<typeof EvidenceBasis>;

export const ReviewStatus = z.enum(['draft', 'in_review', 'approved', 'revoked']);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

/** REVIEW_REQUIRED is for curator workflows; customer paths treat it exactly like BLOCK. */
export const ValidationOutcome = z.enum(['PASS', 'BLOCK', 'REVIEW_REQUIRED']);
export type ValidationOutcome = z.infer<typeof ValidationOutcome>;

export const CHECK_IDS = [
  'eligibility',
  'graph',
  'exclusions',
  'allergens',
  'instructions',
  'food_safety',
  'nutrient_sufficiency',
  'batch',
  'adult_energy',
  'pediatric',
  'rule_status',
  'selection',
] as const;
export type CheckId = (typeof CHECK_IDS)[number];

export function isCheckId(value: unknown): value is CheckId {
  return typeof value === 'string' && (CHECK_IDS as readonly string[]).includes(value);
}

/** Pointer to the exact record a decision used; `path` is the route through the graph, root first. */
export interface EvidenceRef {
  table: string;
  id: string;
  version: string;
  path?: readonly string[];
}

export interface CheckResult {
  check: CheckId;
  outcome: ValidationOutcome;
  reasonCodes: ReasonCode[];
  evidenceRefs: EvidenceRef[];
  /** Diners the result concerns (member or dependent IDs). */
  dinerIds: string[];
  ruleRefs: { ruleId: string; ruleVersion: string }[];
}

export interface ValidationResult {
  outcome: ValidationOutcome;
  reasonCodes: ReasonCode[];
  evidenceRefs: EvidenceRef[];
  policyVersion: string | null;
  inputDigest: string;
  engineVersion: string;
  checks: CheckResult[];
  evaluatedAt: string;
}
