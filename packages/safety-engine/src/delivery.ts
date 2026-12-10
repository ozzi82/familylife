/**
 * Kill-switch mapping (§10) and the delivery-time recheck (§8, pipeline step 12). Pure.
 * A switch can only make the system more restrictive; nothing here can turn BLOCK into PASS.
 */
import type { ReasonCode } from '@familylife/shared';
import { ELIGIBILITY_FEATURES, type EligibilityFeature, type KillSwitchState } from './eligibility';

export const KILL_SWITCH_IDS = [
  'KS-ALL',
  'KS-PUBLISH',
  'KS-AI',
  'KS-CHAT',
  'KS-DELIVERY',
  'KS-SUBSTITUTION',
  'KS-WEIGHT',
  'KS-HOUSEHOLD',
] as const;
export type KillSwitchId = (typeof KILL_SWITCH_IDS)[number];

export interface KillSwitchRow {
  switchId: string;
  /** Set only for KS-HOUSEHOLD. */
  householdId: string | null;
  active: boolean;
}

const FEATURES_BY_SWITCH: Record<string, readonly EligibilityFeature[]> = {
  'KS-ALL': ELIGIBILITY_FEATURES,
  'KS-HOUSEHOLD': ELIGIBILITY_FEATURES,
  'KS-AI': ['ai_suggestion'],
  'KS-SUBSTITUTION': ['grocery_substitution'],
  'KS-WEIGHT': ['adult_deficit'],
  'KS-DELIVERY': ['delivery'],
  'KS-PUBLISH': [],
  'KS-CHAT': [],
};

/**
 * Engine view of the switches for one household. `rows === null` means the state could not be
 * read, which blocks everything. An unrecognized active switch blocks everything as well.
 */
export function killSwitchStateFor(
  rows: readonly KillSwitchRow[] | null,
  householdId: string,
): KillSwitchState {
  if (rows === null) return { readable: false };
  const active = new Set<EligibilityFeature>();
  for (const row of rows) {
    if (!row.active) continue;
    if (row.switchId === 'KS-HOUSEHOLD' && row.householdId !== householdId) continue;
    const features = FEATURES_BY_SWITCH[row.switchId];
    for (const f of features ?? ELIGIBILITY_FEATURES) active.add(f);
  }
  return { readable: true, active: ELIGIBILITY_FEATURES.filter((f) => active.has(f)) };
}

/** Switches that stop publication for a household (§10: KS-ALL, KS-PUBLISH, KS-HOUSEHOLD). */
export function publicationBlockedBy(
  rows: readonly KillSwitchRow[] | null,
  householdId: string,
): boolean {
  if (rows === null) return true;
  return rows.some(
    (r) =>
      r.active &&
      (r.switchId === 'KS-ALL' ||
        r.switchId === 'KS-PUBLISH' ||
        (r.switchId === 'KS-HOUSEHOLD' && r.householdId === householdId) ||
        !(KILL_SWITCH_IDS as readonly string[]).includes(r.switchId)),
  );
}

export const DELIVERY_SURFACES = [
  'screen',
  'chat',
  'notification',
  'export',
  'shopping_list',
  'scheduled_job',
  'api',
  'offline_sync',
] as const;
export type DeliverySurface = (typeof DELIVERY_SURFACES)[number];

export interface PublishedRecommendationRef {
  id: string;
  householdId: string;
  status: 'current' | 'superseded' | 'invalidated';
  householdSafetyRevision: number;
  policyVersion: string;
  ingredientVersionIds: readonly string[];
}

export interface CurrentDeliveryState {
  householdSafetyRevision: number | null;
  currentPolicyVersion: string | null;
  /** Bound ingredient versions that are now revoked or no longer approved. */
  withdrawnIngredientVersionIds: readonly string[];
  /** Result of the eligibility gate for the household with current profiles. */
  eligibility: 'PASS' | 'BLOCK';
  killSwitches: readonly KillSwitchRow[] | null;
}

export interface DeliveryDecision {
  deliver: boolean;
  reasonCodes: ReasonCode[];
}

/** Every read or send of a recommendation goes through this (T-SAF-035, T-SAF-037). Total. */
export function recheckAtDelivery(input: {
  recommendation: PublishedRecommendationRef;
  current: CurrentDeliveryState;
  surface: DeliverySurface;
}): DeliveryDecision {
  try {
    const { recommendation: rec, current, surface } = input;
    const codes = new Set<ReasonCode>();
    if (!(DELIVERY_SURFACES as readonly string[]).includes(surface)) codes.add('SYS_EXCEPTION');

    const switches = killSwitchStateFor(current.killSwitches, rec.householdId);
    const surfaceFeature: EligibilityFeature = 'delivery';
    const pushSurface = surface === 'notification' || surface === 'scheduled_job';
    if (!switches.readable) codes.add('SYS_KILL_SWITCH_ACTIVE');
    else if (switches.active.includes('meal_recommendation')) codes.add('SYS_KILL_SWITCH_ACTIVE');
    else if (pushSurface && switches.active.includes(surfaceFeature))
      codes.add('SYS_KILL_SWITCH_ACTIVE');
    if (
      surface === 'chat' &&
      (current.killSwitches ?? []).some((r) => r.active && r.switchId === 'KS-CHAT')
    ) {
      codes.add('SYS_KILL_SWITCH_ACTIVE');
    }

    if (rec.status === 'invalidated') codes.add('DLV_REVOKED');
    else if (rec.status === 'superseded') codes.add('DLV_VERSION_SUPERSEDED');
    else if (rec.status !== 'current') codes.add('SYS_EXCEPTION');

    if (current.withdrawnIngredientVersionIds.some((id) => rec.ingredientVersionIds.includes(id))) {
      codes.add('DLV_REVOKED');
    }
    if (
      current.householdSafetyRevision === null ||
      current.householdSafetyRevision !== rec.householdSafetyRevision ||
      current.eligibility !== 'PASS'
    ) {
      codes.add('DLV_ELIGIBILITY_CHANGED');
    }
    if (current.currentPolicyVersion === null) codes.add('SYS_POLICY_VERSION_UNKNOWN');
    else if (current.currentPolicyVersion !== rec.policyVersion)
      codes.add('DLV_VERSION_SUPERSEDED');

    const reasonCodes = [...codes].sort();
    return { deliver: reasonCodes.length === 0, reasonCodes };
  } catch {
    return { deliver: false, reasonCodes: ['SYS_EXCEPTION'] };
  }
}
