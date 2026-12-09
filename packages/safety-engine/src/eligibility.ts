import {
  AdultEnergyProfile,
  DinerSafetyProfile,
  type AgeBand,
  type MemberId,
  type ReasonCode,
} from '@familylife/shared';
import { z } from 'zod';

/**
 * Eligibility gate — pipeline step 3 (docs/safety/SAFETY_ENGINE.md §5).
 *
 * Pure and total: no I/O, no clock reads, never throws. Any malformed input or
 * unexpected error yields BLOCK. PASS means the eligibility conditions hold; it
 * does NOT mean any food is safe to eat.
 */

export const ELIGIBILITY_FEATURES = [
  'meal_recommendation',
  'ai_suggestion',
  'grocery_substitution',
  'adult_deficit',
  'delivery',
] as const;
export type EligibilityFeature = (typeof ELIGIBILITY_FEATURES)[number];

export type RuleStatus = 'draft' | 'in_review' | 'approved' | 'retired';

/** Rules the adult deficit feature depends on (SAFETY_ENGINE.md §5, D3). */
export const DEFICIT_REQUIRED_RULES = ['R-MET-005', 'R-MET-006', 'R-ELG-001', 'R-ELG-002'] as const;

export interface SafetyPolicySnapshot {
  /** null or empty when the policy version cannot be determined. */
  version: string | null;
  /** Dependent age bands approved for the beta (AS-19). Empty means none are supported. */
  supportedAgeBands: readonly AgeBand[];
  /** Reconfirmation interval in days; null while the value is TBD (AS-20). */
  reconfirmationIntervalDays: number | null;
  /** Rule statuses by rule ID; a missing entry means the state is unknown. */
  ruleStatuses: Readonly<Record<string, RuleStatus>>;
}

export type KillSwitchState =
  { readable: true; active: readonly EligibilityFeature[] } | { readable: false };

export interface EligibilityInput {
  householdId: string;
  /** Member and dependent IDs that belong to the household, from the server, not the client. */
  householdMemberIds: readonly string[];
  diners: readonly unknown[];
  feature: EligibilityFeature;
  /** Required when feature = 'adult_deficit'. */
  adultEnergy?: unknown;
  /** Latest change to the diner set or to any diner's restrictions (ISO instant), or null if none recorded. */
  lastDinerSetOrRestrictionChangeAt: string | null;
  /** Whether the acting adult holds every required consent and notice version. */
  actingAdultConsentsCurrent: boolean;
  policy: SafetyPolicySnapshot;
  killSwitches: KillSwitchState;
  mode: 'production' | 'non_production';
  /** Current time, passed in (ISO instant). */
  now: string;
}

export interface EligibilityResult {
  outcome: 'PASS' | 'BLOCK';
  /** Sorted, de-duplicated union of all reason codes. */
  reasonCodes: ReasonCode[];
  /** Restricted: per-diner reasons are shown only to that adult or the dependent's guardian. */
  perDiner: Record<string, ReasonCode[]>;
  policyVersion: string | null;
}

const AUTOMATION_FEATURES: readonly EligibilityFeature[] = [
  'meal_recommendation',
  'ai_suggestion',
  'grocery_substitution',
  'delivery',
];

const DAY_MS = 24 * 60 * 60 * 1000;

export function evaluateEligibility(input: EligibilityInput): EligibilityResult {
  try {
    return evaluate(input);
  } catch {
    return block(['SYS_EXCEPTION'], {}, safePolicyVersion(input));
  }
}

function evaluate(input: EligibilityInput): EligibilityResult {
  const global = new Set<ReasonCode>();
  const perDiner: Record<string, Set<ReasonCode>> = {};
  const policyVersion = safePolicyVersion(input);
  const addDiner = (id: string, code: ReasonCode): void => {
    (perDiner[id] ??= new Set()).add(code);
  };

  if (!(ELIGIBILITY_FEATURES as readonly string[]).includes(input.feature)) {
    return block(['SYS_EXCEPTION'], {}, policyVersion);
  }

  const now = Date.parse(input.now);
  if (Number.isNaN(now)) return block(['SYS_EXCEPTION'], {}, policyVersion);

  // E1 kill switches (unreadable state blocks).
  if (!input.killSwitches.readable || input.killSwitches.active.includes(input.feature)) {
    global.add('SYS_KILL_SWITCH_ACTIVE');
  }

  // E2 policy version.
  if (!policyVersion) global.add('SYS_POLICY_VERSION_UNKNOWN');

  // Parse diners strictly; anything malformed fails closed.
  const parsed = z.array(DinerSafetyProfile).safeParse(input.diners);
  if (!parsed.success) {
    global.add('SYS_EXCEPTION');
    return finish(global, perDiner, policyVersion);
  }
  const diners = parsed.data;

  // E3 empty diner set.
  if (diners.length === 0) global.add('ELIG_DINER_SET_EMPTY');

  const members = new Set(input.householdMemberIds);
  const lastChange =
    input.lastDinerSetOrRestrictionChangeAt === null
      ? null
      : Date.parse(input.lastDinerSetOrRestrictionChangeAt);
  if (lastChange !== null && Number.isNaN(lastChange)) {
    global.add('SYS_EXCEPTION');
  }

  if (input.feature === 'adult_deficit') {
    evaluateDeficit(input, diners, members, global, addDiner);
    return finish(global, perDiner, policyVersion);
  }

  if (!AUTOMATION_FEATURES.includes(input.feature)) {
    global.add('SYS_EXCEPTION');
    return finish(global, perDiner, policyVersion);
  }

  // E13 consents of the acting adult.
  if (!input.actingAdultConsentsCurrent) global.add('ELIG_CONSENT_MISSING');

  for (const diner of diners) {
    const id = diner.memberId;

    // E4 membership (household ID on the profile must also match).
    if (!members.has(id) || diner.householdId !== input.householdId) {
      addDiner(id, 'ELIG_DINER_NOT_IN_HOUSEHOLD');
    }

    // E5 screening completed and confirmed by the right person.
    const screening = diner.screening;
    const rightConfirmer =
      screening !== null &&
      (diner.kind === 'adult'
        ? screening.confirmedBy === id
        : diner.guardianIds.includes(screening.confirmedBy));
    if (screening === null || !screening.completed || !rightConfirmer) {
      addDiner(id, 'ELIG_SCREENING_INCOMPLETE');
    }

    if (screening !== null) {
      // E6 conflicting answers.
      if (screening.conflicting) addDiner(id, 'ELIG_SCREENING_CONFLICT');

      // E7 stale screening.
      const confirmedAt = Date.parse(screening.confirmedAt);
      const interval = input.policy.reconfirmationIntervalDays;
      const tooOld = interval !== null && now - confirmedAt > interval * DAY_MS;
      const beforeChange = lastChange !== null && confirmedAt < lastChange;
      const inFuture = confirmedAt > now;
      if (tooOld || beforeChange || inFuture) addDiner(id, 'ELIG_SCREENING_STALE');
    }

    // E8–E10 allergy status.
    switch (diner.allergyStatus) {
      case 'UNKNOWN':
        addDiner(id, 'ELIG_ALLERGY_UNKNOWN');
        break;
      case 'KNOWN':
        addDiner(id, 'ELIG_ALLERGY_KNOWN');
        break;
      case 'SUSPECTED':
        addDiner(id, 'ELIG_ALLERGY_SUSPECTED');
        break;
      case 'NONE_REPORTED':
        break;
    }

    // E11 recorded declarations override the status field.
    if (diner.ambiguousDeclarations.length > 0) {
      addDiner(id, 'ELIG_ALLERGY_AMBIGUOUS_DECLARATION');
    }
    if (diner.allergenIds.length > 0 || diner.customAllergens.length > 0) {
      addDiner(id, 'ELIG_ALLERGY_KNOWN');
    }

    // E12 medical food restrictions (AS-17).
    if (diner.medicalRestrictions.length > 0) addDiner(id, 'ELIG_MEDICAL_RESTRICTION_DECLARED');

    // E14 dependent age band.
    if (diner.kind === 'dependent' && !input.policy.supportedAgeBands.includes(diner.ageBand)) {
      addDiner(id, 'ELIG_AGE_BAND_UNSUPPORTED');
    }
  }

  return finish(global, perDiner, policyVersion);
}

function evaluateDeficit(
  input: EligibilityInput,
  diners: readonly DinerSafetyProfile[],
  members: ReadonlySet<string>,
  global: Set<ReasonCode>,
  addDiner: (id: string, code: ReasonCode) => void,
): void {
  const energy = AdultEnergyProfile.safeParse(input.adultEnergy);
  if (!energy.success) {
    // No valid energy profile means no consenting adult is using targets.
    global.add('ELIG_CONSENT_MISSING');
    return;
  }
  const profile = energy.data;
  const id: MemberId = profile.memberId;
  const diner = diners.find((d) => d.memberId === id);

  if (!diner || !members.has(id) || diner.householdId !== input.householdId) {
    addDiner(id, 'ELIG_DINER_NOT_IN_HOUSEHOLD');
    return;
  }

  // D1 minors never get deficits.
  if (diner.kind !== 'adult') addDiner(id, 'PED_DEFICIT_REQUESTED');

  // D2 exclusions: 'yes' or 'unanswered' excludes.
  const { confirmedAt: _confirmedAt, ...items } = profile.exclusionScreening;
  if (Object.values(items).some((answer) => answer !== 'no')) addDiner(id, 'EN_ADULT_EXCLUDED');

  // D3 required rules.
  for (const ruleId of DEFICIT_REQUIRED_RULES) {
    const status = input.policy.ruleStatuses[ruleId];
    if (status === undefined) global.add('RULE_STATE_UNKNOWN');
    else if (status !== 'approved' && input.mode === 'production') global.add('RULE_NOT_APPROVED');
  }

  // D4 consent.
  if (profile.weightManagementConsent !== 'given') addDiner(id, 'ELIG_CONSENT_MISSING');
}

function safePolicyVersion(input: EligibilityInput): string | null {
  try {
    const v = input.policy.version;
    return typeof v === 'string' && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

function finish(
  global: Set<ReasonCode>,
  perDiner: Record<string, Set<ReasonCode>>,
  policyVersion: string | null,
): EligibilityResult {
  const per: Record<string, ReasonCode[]> = {};
  const all = new Set(global);
  for (const [id, codes] of Object.entries(perDiner)) {
    per[id] = [...codes].sort();
    for (const c of codes) all.add(c);
  }
  if (all.size === 0) {
    return { outcome: 'PASS', reasonCodes: [], perDiner: per, policyVersion };
  }
  return { outcome: 'BLOCK', reasonCodes: [...all].sort(), perDiner: per, policyVersion };
}

function block(
  codes: ReasonCode[],
  perDiner: Record<string, ReasonCode[]>,
  policyVersion: string | null,
): EligibilityResult {
  return { outcome: 'BLOCK', reasonCodes: [...codes].sort(), perDiner, policyVersion };
}
