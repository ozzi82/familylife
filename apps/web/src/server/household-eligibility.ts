/**
 * Builds the eligibility gate input (SAFETY_ENGINE.md §5) from the household safety view.
 * Pure: no I/O and no clock; `now` is passed in.
 *
 * Medical restriction kinds are withheld by the database view (diagnoses stay private); a
 * declared restriction is represented as OTHER_MEDICAL, which is all rule E12 needs.
 */
import type { DinerSafetyRow } from '@familylife/database';
import type {
  EligibilityInput,
  EligibilityResult,
  KillSwitchState,
  SafetyPolicySnapshot,
} from '@familylife/safety-engine';
import type { ReasonCode } from '@familylife/shared';

/** Used when no current policy version can be read: the gate then blocks (SYS_POLICY_VERSION_UNKNOWN). */
export const UNKNOWN_POLICY: SafetyPolicySnapshot = {
  version: null,
  supportedAgeBands: [],
  reconfirmationIntervalDays: null,
  ruleStatuses: {},
};

/** The notice each adult acknowledges before automation can be considered (E13). Draft text. */
export const DEMO_NOTICE = { kind: 'beta_demo_notice', version: 'draft-2026-12-09' } as const;

export interface HouseholdEligibilityContext {
  householdId: string;
  diners: readonly DinerSafetyRow[];
  lastChange: Date | null;
  actingAdultConsentsCurrent: boolean;
  /**
   * Current policy from safety_policy_versions (the seeded draft has no supported dependent age
   * band, AS-19, and no reconfirmation interval, AS-20). Null when none can be read.
   */
  policy: SafetyPolicySnapshot | null;
  /** From the kill_switches table, read on every evaluation (M2-20). */
  killSwitches: KillSwitchState;
  mode: 'production' | 'non_production';
  now: Date;
}

export function buildEligibilityInput(ctx: HouseholdEligibilityContext): EligibilityInput {
  return {
    householdId: ctx.householdId,
    householdMemberIds: ctx.diners.map((d) => d.subjectId),
    diners: ctx.diners.map((d) => {
      const s = d.screening;
      const base = {
        memberId: d.subjectId,
        householdId: ctx.householdId,
        profileVersion: s?.id ?? 'none',
        screening: s
          ? {
              completed: s.completed,
              confirmedBy: s.confirmedBy,
              confirmedAt: s.confirmedAt.toISOString(),
              conflicting: s.conflicting,
            }
          : null,
        allergyStatus: s?.allergyStatus ?? 'UNKNOWN',
        allergenIds: s?.allergenIds ?? [],
        customAllergens: s?.customAllergens ?? [],
        ambiguousDeclarations: s?.ambiguousDeclarations ?? [],
        medicalRestrictions: s?.hasMedicalRestriction ? ['OTHER_MEDICAL'] : [],
        exclusions: [],
      };
      return d.subjectKind === 'adult'
        ? { ...base, kind: 'adult' }
        : { ...base, kind: 'dependent', ageBand: d.ageBand, guardianIds: d.guardianIds };
    }),
    feature: 'meal_recommendation',
    lastDinerSetOrRestrictionChangeAt: ctx.lastChange?.toISOString() ?? null,
    actingAdultConsentsCurrent: ctx.actingAdultConsentsCurrent,
    policy: ctx.policy ?? UNKNOWN_POLICY,
    killSwitches: ctx.killSwitches,
    mode: ctx.mode,
    now: ctx.now.toISOString(),
  };
}

/** Plain-language explanations. Wording is draft and needs RD/legal review before release. */
const REASON_TEXT: Partial<Record<ReasonCode, string>> = {
  SYS_KILL_SWITCH_ACTIVE: 'Automatic planning is switched off right now.',
  SYS_POLICY_VERSION_UNKNOWN: 'The safety policy could not be confirmed.',
  SYS_EXCEPTION: 'A safety check could not be completed, so planning stays off.',
  ELIG_DINER_SET_EMPTY: 'Nobody is set up to eat yet.',
  ELIG_DINER_NOT_IN_HOUSEHOLD: 'Someone in the plan is not part of this household.',
  ELIG_SCREENING_INCOMPLETE: 'The safety questions have not been answered yet.',
  ELIG_SCREENING_CONFLICT: 'The answers contradict each other. Please review them.',
  ELIG_SCREENING_STALE: 'Something in the household changed, so the answers need confirming again.',
  ELIG_ALLERGY_UNKNOWN: 'Food allergy status is not known.',
  ELIG_ALLERGY_KNOWN: 'A food allergy was reported.',
  ELIG_ALLERGY_SUSPECTED: 'A food allergy is suspected.',
  ELIG_ALLERGY_AMBIGUOUS_DECLARATION: 'An allergy was reported without saying exactly which foods.',
  ELIG_MEDICAL_RESTRICTION_DECLARED: 'A medically advised diet was reported.',
  ELIG_CONSENT_MISSING: 'The demo notice has not been acknowledged.',
  ELIG_AGE_BAND_UNSUPPORTED:
    'Automatic planning for children needs a pediatric review first, so it is not available yet.',
};

export function reasonText(code: ReasonCode): string {
  return REASON_TEXT[code] ?? `A safety check did not pass (${code}).`;
}

export interface EligibilitySummary {
  outcome: 'PASS' | 'BLOCK';
  householdReasons: string[];
  /** Detail per diner, only for diners the viewer may see (self and guarded dependents). */
  visibleDinerReasons: Record<string, string[]>;
  /** Diners whose detail is private to someone else; only whether they block is shown. */
  privateDinerBlocks: Record<string, boolean>;
}

/** Restricts per-diner reasons to the viewer's own profile and dependents they guard. */
export function summarizeForViewer(
  result: EligibilityResult,
  diners: readonly DinerSafetyRow[],
  viewerMembershipId: string,
): EligibilitySummary {
  const dinerCodes = new Set(Object.values(result.perDiner).flat());
  const householdReasons = result.reasonCodes
    .filter((code) => !dinerCodes.has(code))
    .map(reasonText);
  const visibleDinerReasons: Record<string, string[]> = {};
  const privateDinerBlocks: Record<string, boolean> = {};
  for (const diner of diners) {
    const codes = result.perDiner[diner.subjectId] ?? [];
    const visible =
      diner.subjectId === viewerMembershipId ||
      (diner.subjectKind === 'dependent' && diner.guardianIds.includes(viewerMembershipId));
    if (visible) visibleDinerReasons[diner.subjectId] = codes.map(reasonText);
    else privateDinerBlocks[diner.subjectId] = codes.length > 0;
  }
  return { outcome: result.outcome, householdReasons, visibleDinerReasons, privateDinerBlocks };
}
