/**
 * Publication service (SAFETY_ENGINE.md §7, M2-15, M2-16, M2-19). The only writer of validation
 * records and recommendation versions, through the `publisher` role on its own connection.
 *
 * publishPlan always re-runs the engine itself; a caller cannot hand it a result. Inside one
 * publisher transaction it locks the household safety row, re-reads every bound version, writes
 * the validation record and the recommendation version, and audits. Any difference, exception,
 * timeout or outage publishes nothing.
 */
import { sql } from 'drizzle-orm';
import {
  canonicalJson,
  computeInputDigest,
  publicationBlockedBy,
  validatePlan,
  type PlanValidationInput,
} from '@familylife/safety-engine';
import { isReasonCode, type ReasonCode, type ValidationResult } from '@familylife/shared';
import {
  withPublisherTransaction,
  type Database,
  type UserTransaction,
  type VerifiedClaims,
} from './client';
import {
  loadCatalogSnapshot,
  loadKillSwitchRows,
  loadOntologySnapshot,
  loadPolicySnapshot,
  loadRuleSnapshot,
} from './safety-catalog';

type Row = Record<string, unknown>;
const rowsOf = (result: unknown): Row[] => result as Row[];

export interface PublishRequest {
  householdId: string;
  /** Plan slot the recommendation fills, for example "2026-12-14/dinner". */
  planSlot: string;
  /** Same key, same outcome (§7.2). */
  idempotencyKey: string;
  input: PlanValidationInput;
  aiRunId?: string | null;
}

export type PublishOutcome =
  | { published: true; recommendationId: string; validationRecordId: string; replayed: boolean }
  | { published: false; reasonCodes: ReasonCode[] };

class PublicationRejected extends Error {
  constructor(readonly reasonCodes: ReasonCode[]) {
    super('publication rejected');
  }
}

export const PUBLICATION_TIMEOUT_MS = 10_000;

/** Validate with the engine, then publish only a PASS whose bound versions are all current. */
export async function publishPlan(
  db: Database,
  claims: VerifiedClaims,
  request: PublishRequest,
): Promise<PublishOutcome> {
  let result: ValidationResult;
  try {
    result = validatePlan(request.input);
  } catch {
    return { published: false, reasonCodes: ['SYS_EXCEPTION'] };
  }
  return publishValidated(db, claims, request, result);
}

/**
 * Publication transaction for an engine result. Not exported from the package: production code
 * reaches it only through publishPlan. Tests use it to exercise the PASS path, because no real
 * plan can pass until the Milestone 3 checks exist.
 */
export async function publishValidated(
  db: Database,
  claims: VerifiedClaims,
  request: PublishRequest,
  result: ValidationResult,
  options: { timeoutMs?: number } = {},
): Promise<PublishOutcome> {
  const timeoutMs = options.timeoutMs ?? PUBLICATION_TIMEOUT_MS;
  const outcome = await failClosed(
    (signal) =>
      withPublisherTransaction(db, claims, async (tx) => {
        // The database aborts the transaction before the caller gives up waiting.
        await tx.execute(
          sql.raw(`set local statement_timeout = ${Math.max(1, Math.floor(timeoutMs))}`),
        );
        await tx.execute(sql.raw(`set local lock_timeout = ${Math.max(1, Math.floor(timeoutMs))}`));
        const published = await publishInTransaction(tx, request, result);
        // Roll back rather than commit after the caller has been told it failed.
        if (signal.timedOut) throw new TimeoutError();
        return published;
      }),
    timeoutMs + 2_000,
  );
  if (!outcome.published) {
    await recordBlockedAttempt(db, claims, request, result, outcome.reasonCodes);
  }
  return outcome;
}

async function publishInTransaction(
  tx: UserTransaction,
  request: PublishRequest,
  result: ValidationResult,
): Promise<PublishOutcome> {
  const { input } = request;

  const existing = rowsOf(
    await tx.execute(sql`
      select id::text as id, validation_record_id::text as vr from recommendation_versions
      where idempotency_key = ${request.idempotencyKey}`),
  )[0];
  if (existing) {
    return {
      published: true,
      recommendationId: String(existing['id']),
      validationRecordId: String(existing['vr']),
      replayed: true,
    };
  }

  if (result.outcome !== 'PASS') reject('PUB_NOT_PASS', ...result.reasonCodes);
  if (
    input.householdId !== request.householdId ||
    result.inputDigest !== computeInputDigest(input) ||
    result.policyVersion !== input.policy.version
  ) {
    reject('PUB_DIGEST_MISMATCH');
  }

  // 3. Lock the household safety row; concurrent profile changes wait or have already bumped it.
  const lockRow = rowsOf(
    await tx.execute(sql`select app.lock_household_safety(${request.householdId}) as revision`),
  )[0];
  if (Number(lockRow?.['revision']) !== input.householdSafetyRevision)
    reject('PUB_PROFILE_CHANGED');

  // 6. Kill switches (unreadable state blocks; see failClosed).
  if (publicationBlockedBy(await loadKillSwitchRows(tx), request.householdId)) {
    reject('SYS_KILL_SWITCH_ACTIVE');
  }

  // 4–5. Re-read every bound version and compare with the snapshot that was validated.
  const policy = await loadPolicySnapshot(tx);
  if (!policy) reject('SYS_POLICY_VERSION_UNKNOWN');
  const stale: string[] = [];
  if (canonicalJson(policy) !== canonicalJson(input.policy)) stale.push('policy');
  if (canonicalJson(await loadRuleSnapshot(tx)) !== canonicalJson(input.rules)) stale.push('rules');
  if (canonicalJson(await loadOntologySnapshot(tx)) !== canonicalJson(input.ontology)) {
    stale.push('ontology');
  }
  const roots = [...new Set(input.meals.flatMap((m) => m.ingredientVersionIds))].sort();
  const current = await loadCatalogSnapshot(tx, roots, input.policy.graphLimits);
  if (canonicalJson(current.catalog) !== canonicalJson(input.catalog)) stale.push('catalog');
  const byId = <T extends { id: string }>(rows: readonly T[]): T[] =>
    [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
  if (canonicalJson(byId(current.evidence)) !== canonicalJson(byId(input.evidence))) {
    stale.push('evidence');
  }
  if (stale.length > 0) reject('PUB_VERSION_STALE');

  // 7. Validation record.
  const ingredientVersionIds = Object.keys(input.catalog.versions).sort();
  const bound = {
    householdSafetyRevision: input.householdSafetyRevision,
    policyVersion: input.policy.version,
    ingredientVersionIds,
    evidence: byId(input.evidence).map((e) => [e.id, e.version]),
    rules: input.rules.rules,
    dinerProfileVersions: [...input.diners]
      .map((d) => [d.memberId, d.profileVersion])
      .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)),
  };
  const vr = rowsOf(
    await tx.execute(sql`
      insert into validation_records
        (household_id, outcome, reason_codes, evidence_refs, policy_version, input_digest,
         engine_version, checks, bound, household_safety_revision, ai_run_id, requested_by_user_id)
      values (${request.householdId}, ${result.outcome},
              array(select jsonb_array_elements_text(${JSON.stringify(result.reasonCodes)}::jsonb)),
              ${JSON.stringify(result.evidenceRefs)}::jsonb, ${input.policy.version}, ${result.inputDigest},
              ${result.engineVersion}, ${JSON.stringify(result.checks)}::jsonb, ${JSON.stringify(bound)}::jsonb,
              ${input.householdSafetyRevision}, ${request.aiRunId ?? null}, app.current_user_id())
      returning id::text as id`),
  )[0];
  const validationRecordId = String(vr?.['id']);

  // 8. Supersede the slot's current version, then insert the new one (structured content only).
  await tx.execute(sql`
    update recommendation_versions set status = 'superseded', status_changed_at = now()
    where household_id = ${request.householdId} and plan_slot = ${request.planSlot} and status = 'current'`);
  const content = {
    meals: input.meals.map((m) => ({
      recipeVersionId: m.recipeVersionId,
      ingredientVersionIds: [...m.ingredientVersionIds],
      dinerIds: [...m.dinerIds],
      portions: m.portions.map((p) => ({ dinerId: p.dinerId, batchFraction: p.batchFraction })),
    })),
  };
  const rec = rowsOf(
    await tx.execute(sql`
      insert into recommendation_versions
        (household_id, plan_slot, validation_record_id, validation_outcome, content,
         ingredient_version_ids, household_safety_revision, policy_version, idempotency_key)
      values (${request.householdId}, ${request.planSlot}, ${validationRecordId}, 'PASS',
              ${JSON.stringify(content)}::jsonb,
              array(select jsonb_array_elements_text(${JSON.stringify(ingredientVersionIds)}::jsonb))::uuid[],
              ${input.householdSafetyRevision}, ${input.policy.version}, ${request.idempotencyKey})
      returning id::text as id`),
  )[0];
  const recommendationId = String(rec?.['id']);

  // 9. Audit (delivery jobs are enqueued here once deliveries exist, ADR-0005).
  await tx.execute(sql`
    insert into audit_events (household_id, actor_user_id, action, subject_table, subject_id, details)
    values (${request.householdId}, app.current_user_id(), 'recommendation.published',
            'recommendation_versions', ${recommendationId},
            ${JSON.stringify({ validationRecordId, planSlot: request.planSlot, digest: result.inputDigest })}::jsonb)`);

  return { published: true, recommendationId, validationRecordId, replayed: false };
}

function reject(...codes: ReasonCode[]): never {
  throw new PublicationRejected([...new Set(codes)]);
}

/** Records a blocked attempt (§7.2). Best effort: a failure here never changes the outcome. */
async function recordBlockedAttempt(
  db: Database,
  claims: VerifiedClaims,
  request: PublishRequest,
  result: ValidationResult,
  reasonCodes: ReasonCode[],
): Promise<void> {
  try {
    await withPublisherTransaction(db, claims, (tx) =>
      tx.execute(sql`
        insert into safety_events (household_id, kind, reason_codes, input_digest, details)
        values (${request.householdId}, 'publication_blocked',
                array(select jsonb_array_elements_text(${JSON.stringify(reasonCodes)}::jsonb)),
                ${/^[0-9a-f]{64}$/.test(result.inputDigest) ? result.inputDigest : null},
                ${JSON.stringify({ planSlot: request.planSlot })}::jsonb)`),
    );
  } catch {
    // Database unreachable: nothing was published, which is the safe outcome.
  }
}

const DB_UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'CONNECTION_CLOSED',
  'CONNECTION_ENDED',
  'CONNECTION_DESTROYED',
  'CONNECT_TIMEOUT',
  '57P01',
  '57P02',
  '57P03',
]);

/** Maps any thrown error to a reason code; a timeout or outage never yields a less restrictive path. */
export function reasonForError(error: unknown): ReasonCode[] {
  if (error instanceof PublicationRejected) return error.reasonCodes.filter(isReasonCode);
  if (error instanceof TimeoutError) return ['SYS_TIMEOUT'];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const code = String((current as { code?: unknown }).code ?? '');
    if (code === '57014' || code === '55P03') return ['SYS_TIMEOUT'];
    if (DB_UNAVAILABLE_CODES.has(code) || code.startsWith('08')) return ['SYS_DB_UNAVAILABLE'];
    current = (current as { cause?: unknown }).cause;
  }
  return ['SYS_EXCEPTION'];
}

export class TimeoutError extends Error {
  constructor() {
    super('timed out');
  }
}

/** Fail-closed wrapper (M2-19): exceptions and timeouts become a block with reason codes. */
export async function failClosed(
  fn: (signal: { timedOut: boolean }) => Promise<PublishOutcome>,
  timeoutMs: number,
): Promise<PublishOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const signal = { timedOut: false };
  try {
    const timeout = new Promise<never>((_, rejectTimeout) => {
      timer = setTimeout(() => {
        signal.timedOut = true;
        rejectTimeout(new TimeoutError());
      }, timeoutMs);
    });
    const work = fn(signal);
    work.catch(() => undefined);
    return await Promise.race([work, timeout]);
  } catch (error) {
    const reasonCodes = reasonForError(error);
    return {
      published: false,
      reasonCodes: reasonCodes.length > 0 ? reasonCodes : ['SYS_EXCEPTION'],
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
