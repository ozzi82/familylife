/**
 * Result combination (§6.3), input digest (§7.1) and whole-plan validation (pipeline step 9).
 * Pure: the digest uses SHA-256 over a canonical JSON serialization (ADR-0009, AS-26).
 */
import { createHash } from 'node:crypto';
import {
  isCheckId,
  isReasonCode,
  type CheckResult,
  type DinerSafetyProfile,
  type EvidenceRef,
  type ReasonCode,
  type ValidationOutcome,
  type ValidationResult,
} from '@familylife/shared';
import type {
  AllergenEvidenceRow,
  AllergenOntologySnapshot,
  GraphLimits,
  IngredientCatalogSnapshot,
} from './catalog';
import {
  blockedCheck,
  checkAllergens,
  checkExclusions,
  checkGraph,
  checkRuleStatus,
  type RuleSnapshot,
} from './checks';
import {
  evaluateEligibility,
  type EligibilityInput,
  type KillSwitchState,
  type SafetyPolicySnapshot,
} from './eligibility';
import { resolveIngredientGraph } from './graph';

export const ENGINE_VERSION = 'safety-engine@0.2.0';

const OUTCOMES: readonly ValidationOutcome[] = ['PASS', 'BLOCK', 'REVIEW_REQUIRED'];

/** §6.3: empty → BLOCK; any BLOCK → BLOCK; any REVIEW_REQUIRED → REVIEW_REQUIRED; else PASS. */
export function combineResults(checks: readonly CheckResult[]): {
  outcome: ValidationOutcome;
  reasonCodes: ReasonCode[];
  evidenceRefs: EvidenceRef[];
} {
  if (checks.length === 0) {
    return { outcome: 'BLOCK', reasonCodes: ['SYS_EXCEPTION'], evidenceRefs: [] };
  }
  const codes = new Set<ReasonCode>();
  const refs: EvidenceRef[] = [];
  let anyBlock = false;
  let anyReview = false;
  for (const c of checks) {
    const valid =
      isCheckId(c.check) &&
      OUTCOMES.includes(c.outcome) &&
      Array.isArray(c.reasonCodes) &&
      c.reasonCodes.every((code) => isReasonCode(code));
    if (!valid) {
      anyBlock = true;
      codes.add('SYS_EXCEPTION');
      continue;
    }
    for (const code of c.reasonCodes) codes.add(code);
    refs.push(...c.evidenceRefs);
    if (c.outcome === 'BLOCK') anyBlock = true;
    else if (c.outcome === 'REVIEW_REQUIRED') anyReview = true;
    // A PASS that carries reason codes is contradictory: treat as BLOCK.
    if (c.outcome === 'PASS' && c.reasonCodes.length > 0) anyBlock = true;
  }
  const outcome: ValidationOutcome = anyBlock ? 'BLOCK' : anyReview ? 'REVIEW_REQUIRED' : 'PASS';
  return { outcome, reasonCodes: [...codes].sort(), evidenceRefs: refs };
}

/** Canonical JSON: object keys sorted at every level; undefined dropped; non-finite numbers rejected. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
  if (value === null) return null;
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Non-finite number in digest input');
    return value;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonicalize(v);
    }
    return out;
  }
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  throw new Error(`Unsupported value in digest input: ${typeof value}`);
}

export function computeDigest(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export interface MealValidationInput {
  /** Recipe version the meal uses; bound by the digest. */
  recipeVersionId: string;
  /** Every component of the recipe version, including optional items, garnishes, oils and sauces. */
  ingredientVersionIds: readonly string[];
  /** Diners eating this meal (member or dependent IDs). */
  dinerIds: readonly string[];
  /** Portion quantities as bound values (structure settled in Milestone 3). */
  portions: readonly { dinerId: string; batchFraction: number }[];
}

export interface PlanValidationInput {
  householdId: string;
  /**
   * Household safety revision the snapshot was read at. Bumped in the same transaction as any
   * profile, diner-set, preference or consent change; publication rejects a mismatch (§7.2).
   */
  householdSafetyRevision: number;
  householdMemberIds: readonly string[];
  diners: readonly DinerSafetyProfile[];
  meals: readonly MealValidationInput[];
  catalog: IngredientCatalogSnapshot;
  evidence: readonly AllergenEvidenceRow[];
  ontology: AllergenOntologySnapshot;
  rules: RuleSnapshot;
  /** Rules every plan depends on; absent or unapproved ones block (production). */
  requiredRules: readonly string[];
  policy: SafetyPolicySnapshot & { graphLimits: GraphLimits };
  killSwitches: KillSwitchState;
  lastDinerSetOrRestrictionChangeAt: string | null;
  actingAdultConsentsCurrent: boolean;
  mode: 'production' | 'non_production';
  now: string;
}

/**
 * Checks that exist in the design but are built in Milestone 3. Until then they BLOCK, so
 * validatePlan can never return PASS for a real plan with checks missing.
 */
export const PENDING_CHECKS = [
  ['instructions', 'INS_TEMPLATE_NOT_APPROVED'],
  ['food_safety', 'FS_RULE_MISSING'],
  ['nutrient_sufficiency', 'NUT_DATA_INSUFFICIENT'],
  ['batch', 'NUT_BATCH_NOT_CONSERVED'],
  ['adult_energy', 'RULE_STATE_UNKNOWN'],
  ['pediatric', 'RULE_STATE_UNKNOWN'],
] as const;

/** Digest over everything a validation is bound to (§7.1). Changes when any bound input changes. */
export function computeInputDigest(input: PlanValidationInput): string {
  return computeDigest({
    engineVersion: ENGINE_VERSION,
    householdId: input.householdId,
    householdSafetyRevision: input.householdSafetyRevision,
    householdMemberIds: [...input.householdMemberIds].sort(),
    diners: [...input.diners].sort((a, b) => (a.memberId < b.memberId ? -1 : 1)),
    meals: input.meals,
    catalog: Object.keys(input.catalog.versions)
      .sort()
      .map((id) => input.catalog.versions[id]),
    evidence: input.evidence
      .map((e) => [
        e.id,
        e.version,
        e.ingredientVersionId,
        e.allergenId,
        e.basis,
        e.state,
        e.reviewStatus,
        e.stale,
      ])
      .sort(),
    ontology: input.ontology,
    rules: input.rules,
    requiredRules: [...input.requiredRules].sort(),
    policy: input.policy,
    killSwitches: input.killSwitches,
    lastChange: input.lastDinerSetOrRestrictionChangeAt,
    consents: input.actingAdultConsentsCurrent,
    mode: input.mode,
  });
}

/**
 * Whole-plan validation. Re-runs eligibility, then every check for every meal and diner.
 * Total: any exception yields BLOCK with SYS_EXCEPTION. Never relaxes a hard constraint.
 */
export function validatePlan(input: PlanValidationInput): ValidationResult {
  let digest: string;
  try {
    digest = computeInputDigest(input);
  } catch {
    digest = '';
  }
  try {
    if (!digest) throw new Error('digest');
    const checks: CheckResult[] = [];

    const eligibilityInput: EligibilityInput = {
      householdId: input.householdId,
      householdMemberIds: input.householdMemberIds,
      diners: input.diners,
      feature: 'meal_recommendation',
      lastDinerSetOrRestrictionChangeAt: input.lastDinerSetOrRestrictionChangeAt,
      actingAdultConsentsCurrent: input.actingAdultConsentsCurrent,
      policy: input.policy,
      killSwitches: input.killSwitches,
      mode: input.mode,
      now: input.now,
    };
    const eligibility = evaluateEligibility(eligibilityInput);
    checks.push({
      check: 'eligibility',
      outcome: eligibility.outcome,
      reasonCodes: eligibility.reasonCodes,
      evidenceRefs: [],
      dinerIds: Object.keys(eligibility.perDiner).sort(),
      ruleRefs: [],
    });

    if (input.meals.length === 0) checks.push(blockedCheck('graph', 'GRAPH_MALFORMED'));
    for (const meal of input.meals) {
      const mealDiners = input.diners.filter((d) => meal.dinerIds.includes(d.memberId));
      if (mealDiners.length !== meal.dinerIds.length || mealDiners.length === 0) {
        checks.push(blockedCheck('eligibility', 'ELIG_DINER_NOT_IN_HOUSEHOLD'));
      }
      const graph = resolveIngredientGraph({
        roots: meal.ingredientVersionIds,
        catalog: input.catalog,
        limits: input.policy.graphLimits,
      });
      checks.push(checkGraph(graph));
      checks.push(checkExclusions(graph, mealDiners));
      checks.push(checkAllergens(graph, mealDiners, input.evidence, input.ontology));
    }
    checks.push(checkRuleStatus(input.requiredRules, input.rules, input.mode));
    for (const [check, code] of PENDING_CHECKS) checks.push(blockedCheck(check, code));

    const combined = combineResults(checks);
    return {
      ...combined,
      policyVersion: input.policy.version,
      inputDigest: digest,
      engineVersion: ENGINE_VERSION,
      checks,
      evaluatedAt: input.now,
    };
  } catch {
    return {
      outcome: 'BLOCK',
      reasonCodes: ['SYS_EXCEPTION'],
      evidenceRefs: [],
      policyVersion: null,
      inputDigest: digest,
      engineVersion: ENGINE_VERSION,
      checks: [],
      evaluatedAt: typeof input?.now === 'string' ? input.now : '',
    };
  }
}
