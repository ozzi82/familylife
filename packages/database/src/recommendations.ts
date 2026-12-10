/**
 * The single read path for published recommendations (SAFETY_ENGINE.md §8, M2-18). Every surface
 * (screen, chat, notifications, exports, shopping lists, scheduled jobs, API, offline sync) reads
 * through this function, which rechecks each recommendation against current state at read time.
 * Anything that cannot be checked is withheld.
 */
import { sql } from 'drizzle-orm';
import {
  recheckAtDelivery,
  type DeliverySurface,
  type KillSwitchRow,
  type PublishedRecommendationRef,
} from '@familylife/safety-engine';
import type { ReasonCode } from '@familylife/shared';
import type { UserTransaction } from './client';
import { getHouseholdSafetyRevision, loadKillSwitchRows } from './safety-catalog';

type Row = Record<string, unknown>;
const rowsOf = (result: unknown): Row[] => result as Row[];

export interface DeliverableRecommendation {
  id: string;
  planSlot: string;
  /** Structured content only (IDs, versions, quantities, portions). */
  content: unknown;
  createdAt: Date;
}

export interface RecommendationRead {
  delivered: DeliverableRecommendation[];
  /** Count and reasons only; withheld content is never returned. */
  withheld: { id: string; reasonCodes: ReasonCode[] }[];
  /** Set when the read could not be completed; nothing is delivered then. */
  failure: ReasonCode | null;
}

/**
 * Current recommendations for a household that pass the delivery-time recheck. Runs as app_user
 * (RLS limits rows to the caller's household). `eligibility` is the gate result for the household
 * with current profiles, computed by the caller in the same request.
 */
export async function readDeliverableRecommendations(
  tx: UserTransaction,
  input: { householdId: string; surface: DeliverySurface; eligibility: 'PASS' | 'BLOCK' },
): Promise<RecommendationRead> {
  try {
    const rows = rowsOf(
      await tx.execute(sql`
        select id::text as id, household_id::text as household_id, plan_slot, status, content,
               ingredient_version_ids::text[] as ingredient_version_ids,
               household_safety_revision, policy_version, created_at
        from recommendation_versions
        where household_id = ${input.householdId} and status = 'current'
        order by plan_slot, created_at`),
    );
    if (rows.length === 0) return { delivered: [], withheld: [], failure: null };

    const revision = await getHouseholdSafetyRevision(tx, input.householdId);
    const policyRow = rowsOf(
      await tx.execute(sql`select version from safety_policy_versions where is_current`),
    )[0];
    const allIds = [...new Set(rows.flatMap((r) => r['ingredient_version_ids'] as string[]))];
    const withdrawn = rowsOf(
      await tx.execute(sql`
        select id::text as id from ingredient_versions
        where id::text = any(array(select jsonb_array_elements_text(${JSON.stringify(allIds)}::jsonb)))
          and review_status <> 'approved'`),
    ).map((r) => String(r['id']));
    // Bound versions that no longer exist count as withdrawn.
    const present = new Set(
      rowsOf(
        await tx.execute(sql`
          select id::text as id from ingredient_versions
          where id::text = any(array(select jsonb_array_elements_text(${JSON.stringify(allIds)}::jsonb)))`),
      ).map((r) => String(r['id'])),
    );
    for (const id of allIds) if (!present.has(id)) withdrawn.push(id);

    let switches: KillSwitchRow[] | null;
    try {
      switches = await loadKillSwitchRows(tx);
    } catch {
      switches = null;
    }

    const delivered: DeliverableRecommendation[] = [];
    const withheld: RecommendationRead['withheld'] = [];
    for (const r of rows) {
      const ref: PublishedRecommendationRef = {
        id: String(r['id']),
        householdId: String(r['household_id']),
        status: r['status'] as PublishedRecommendationRef['status'],
        householdSafetyRevision: Number(r['household_safety_revision']),
        policyVersion: String(r['policy_version']),
        ingredientVersionIds: r['ingredient_version_ids'] as string[],
      };
      const decision = recheckAtDelivery({
        recommendation: ref,
        current: {
          householdSafetyRevision: revision,
          currentPolicyVersion: policyRow ? String(policyRow['version']) : null,
          withdrawnIngredientVersionIds: withdrawn,
          eligibility: input.eligibility,
          killSwitches: switches,
        },
        surface: input.surface,
      });
      if (decision.deliver) {
        delivered.push({
          id: ref.id,
          planSlot: String(r['plan_slot']),
          content: r['content'],
          createdAt: new Date(String(r['created_at'])),
        });
      } else {
        withheld.push({ id: ref.id, reasonCodes: decision.reasonCodes });
      }
    }
    return { delivered, withheld, failure: null };
  } catch {
    return { delivered: [], withheld: [], failure: 'SYS_DB_UNAVAILABLE' };
  }
}
