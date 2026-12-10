/**
 * Loads the Family page view model for the signed-in person. Server only.
 * Pipeline steps 1–3 (SAFETY_ENGINE.md): verified identity, household and intended diners,
 * eligibility gate. Nothing here generates recommendations.
 */
import {
  ensureCurrentUser,
  getCurrentUser,
  getHouseholdLastChange,
  getHouseholdSafetyView,
  hasCurrentConsent,
  listOpenInvitations,
  loadKillSwitchRows,
  loadPolicySnapshot,
  withUserTransaction,
  type DinerSafetyRow,
  type OpenInvitation,
} from '@familylife/database';
import { evaluateEligibility, killSwitchStateFor } from '@familylife/safety-engine';
import { readServerConfig } from './config';
import { getDb } from './db';
import {
  buildEligibilityInput,
  DEMO_NOTICE,
  summarizeForViewer,
  type EligibilitySummary,
} from './household-eligibility';
import type { SessionIdentity } from './session';

export type FamilyView =
  | { kind: 'no-household'; displayName: string }
  | {
      kind: 'household';
      displayName: string;
      householdName: string;
      membershipId: string;
      role: string;
      noticeAcknowledged: boolean;
      diners: DinerSafetyRow[];
      lastChange: Date | null;
      eligibility: EligibilitySummary;
      /** Owner only; empty for other adults. */
      openInvitations: OpenInvitation[];
    };

export async function loadFamily(identity: SessionIdentity): Promise<FamilyView> {
  const config = readServerConfig();
  const now = new Date();
  return withUserTransaction(getDb(), { sub: identity.sub }, async (tx) => {
    await ensureCurrentUser(tx, identity.name, true);
    const me = await getCurrentUser(tx);
    if (!me?.membership) return { kind: 'no-household', displayName: identity.name };
    const { householdId, householdName, membershipId, role } = me.membership;
    const diners = await getHouseholdSafetyView(tx, householdId);
    const lastChange = await getHouseholdLastChange(tx, householdId);
    const noticeAcknowledged = await hasCurrentConsent(
      tx,
      membershipId,
      DEMO_NOTICE.kind,
      DEMO_NOTICE.version,
    );
    const openInvitations = role === 'owner' ? await listOpenInvitations(tx, householdId) : [];
    const result = evaluateEligibility(
      buildEligibilityInput({
        householdId,
        diners,
        lastChange,
        actingAdultConsentsCurrent: noticeAcknowledged,
        policy: await loadPolicySnapshot(tx),
        killSwitches: killSwitchStateFor(await loadKillSwitchRows(tx), householdId),
        mode: config.safetyMode,
        now,
      }),
    );
    return {
      kind: 'household',
      displayName: me.displayName,
      householdName,
      membershipId,
      role,
      noticeAcknowledged,
      diners,
      lastChange,
      eligibility: summarizeForViewer(result, diners, membershipId),
      openInvitations,
    };
  });
}

/** Whether a screening is older than the latest household change (needs reconfirming, E7). */
export function needsReconfirming(diner: DinerSafetyRow, lastChange: Date | null): boolean {
  return (
    diner.screening !== null &&
    lastChange !== null &&
    diner.screening.confirmedAt.getTime() < lastChange.getTime()
  );
}
