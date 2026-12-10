/**
 * Safety catalog, publication gate, invalidation and delivery recheck (migration 0004).
 * Synthetic data only. Skipped unless TEST_DATABASE_ADMIN_URL is set.
 * Covers T-SAF-021, 024, 034, 035, 036, 037; T-SEC-006, 013, 019; M2-06..M2-08, M2-15..M2-20, M2-22.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  computeInputDigest,
  isComplete,
  resolveIngredientGraph,
  validatePlan,
  type PlanValidationInput,
} from '@familylife/safety-engine';
import type { DinerSafetyProfile, ValidationResult } from '@familylife/shared';
import * as schema from './all-schema';
import {
  createDatabase,
  withCuratorTransaction,
  withPublisherTransaction,
  withUserTransaction,
  type Database,
  type UserTransaction,
} from './client';
import {
  acceptInvitation,
  addDependent,
  createHousehold,
  createInvitation,
  ensureCurrentUser,
  getCurrentUser,
  recordScreening,
} from './households';
import { publishPlan, publishValidated, type PublishRequest } from './publication';
import { readDeliverableRecommendations } from './recommendations';
import {
  addAllergenEvidence,
  addAllergenRelationship,
  createIngredient,
  createIngredientVersion,
  getHouseholdSafetyRevision,
  loadCatalogSnapshot,
  loadOntologySnapshot,
  loadPolicySnapshot,
  loadRuleSnapshot,
  markEvidenceStale,
  setKillSwitch,
  setReviewStatus,
} from './safety-catalog';
import { createTestDatabase, type TestDatabase } from './test-database';

const adminUrl = process.env['TEST_DATABASE_ADMIN_URL'];
const NINE = [
  'milk',
  'egg',
  'fish',
  'crustacean_shellfish',
  'tree_nuts',
  'peanut',
  'wheat',
  'soy',
  'sesame',
];

async function dbError(promise: Promise<unknown>): Promise<{ code: string; message: string }> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, 'expected the database to refuse the statement').toBeInstanceOf(Error);
  const e = error as Error & { cause?: { code?: string; message?: string }; code?: string };
  return { code: String(e.cause?.code ?? e.code), message: String(e.cause?.message ?? e.message) };
}

describe.skipIf(!adminUrl)(
  'safety catalog and publication (migration 0004)',
  { timeout: 30_000 },
  () => {
    let t: TestDatabase;
    let db: Database;
    const sub = {
      owner: randomUUID(),
      partner: randomUUID(),
      outsider: randomUUID(),
      curatorA: randomUUID(),
      curatorB: randomUUID(),
    };
    const as = <T>(who: string, fn: (tx: UserTransaction) => Promise<T>) =>
      withUserTransaction(db, { sub: who }, fn);
    const curate = <T>(who: string, fn: (tx: UserTransaction) => Promise<T>) =>
      withCuratorTransaction(db, { sub: who }, fn);
    let hh = '';
    let mOwner = '';
    let mPartner = '';
    const iv: Record<string, string> = {};

    /** Leaf with reviewed inherent evidence for all nine allergens (synthetic). */
    async function approvedLeaf(name: string, present: string[] = []): Promise<string> {
      const id = await curate(sub.curatorA, async (tx) => {
        await createIngredient(tx, `ing:${name}`, `${name} (synthetic)`);
        const v = await createIngredientVersion(tx, {
          ingredientId: `ing:${name}`,
          version: 1,
          kind: 'leaf',
          compositionKnown: true,
          source: 'synthetic test fixture',
        });
        for (const a of NINE) {
          await addAllergenEvidence(tx, {
            ingredientVersionId: v,
            allergenId: a,
            basis: 'INHERENT',
            state: present.includes(a) ? 'PRESENT' : 'NO_KNOWN_PRESENCE',
            source: 'synthetic test fixture',
          });
        }
        await setReviewStatus(tx, 'ingredient_versions', v, 'in_review');
        return v;
      });
      await approveAll(id);
      return id;
    }

    async function approveAll(versionId: string): Promise<void> {
      const evidenceIds = (
        await t.owner`select id::text as id from ingredient_allergen_evidence where ingredient_version_id = ${versionId}`
      ).map((r) => String(r['id']));
      await curate(sub.curatorB, async (tx) => {
        await setReviewStatus(tx, 'ingredient_versions', versionId, 'approved');
        for (const e of evidenceIds) {
          await setReviewStatus(tx, 'ingredient_allergen_evidence', e, 'in_review');
          await setReviewStatus(tx, 'ingredient_allergen_evidence', e, 'approved');
        }
      });
    }

    function diner(memberId: string): DinerSafetyProfile {
      return {
        kind: 'adult',
        memberId,
        householdId: hh,
        profileVersion: `${memberId}:v1`,
        screening: {
          completed: true,
          confirmedBy: memberId,
          confirmedAt: '2026-12-10T08:00:00.000Z',
          conflicting: false,
        },
        allergyStatus: 'NONE_REPORTED',
        allergenIds: [],
        customAllergens: [],
        ambiguousDeclarations: [],
        medicalRestrictions: [],
        exclusions: [],
      } as unknown as DinerSafetyProfile;
    }

    /** Snapshot as the snapshot loader would build it, read as the owner (app_user). */
    async function buildInput(roots: string[], portion = 0.5): Promise<PlanValidationInput> {
      return as(sub.owner, async (tx) => {
        const policy = await loadPolicySnapshot(tx);
        if (!policy) throw new Error('no policy');
        const { catalog, evidence } = await loadCatalogSnapshot(tx, roots, policy.graphLimits);
        return {
          householdId: hh,
          householdSafetyRevision: (await getHouseholdSafetyRevision(tx, hh))!,
          householdMemberIds: [mOwner, mPartner],
          diners: [diner(mOwner), diner(mPartner)],
          meals: [
            {
              recipeVersionId: 'rv:synthetic-rice-salad@1',
              ingredientVersionIds: roots,
              dinerIds: [mOwner, mPartner],
              portions: [
                { dinerId: mOwner, batchFraction: portion },
                { dinerId: mPartner, batchFraction: 1 - portion },
              ],
            },
          ],
          catalog,
          evidence,
          ontology: await loadOntologySnapshot(tx),
          rules: await loadRuleSnapshot(tx),
          requiredRules: [],
          policy,
          killSwitches: { readable: true, active: [] },
          lastDinerSetOrRestrictionChangeAt: null,
          actingAdultConsentsCurrent: true,
          mode: 'non_production',
          now: '2026-12-10T12:00:00.000Z',
        };
      });
    }

    /** A PASS for the given input. No real plan passes before Milestone 3, so tests synthesize one. */
    function syntheticPass(input: PlanValidationInput): ValidationResult {
      const r = validatePlan(input);
      return { ...r, outcome: 'PASS', reasonCodes: [], inputDigest: computeInputDigest(input) };
    }

    const request = (input: PlanValidationInput, slot = '2026-12-14/dinner'): PublishRequest => ({
      householdId: hh,
      planSlot: slot,
      idempotencyKey: randomUUID(),
      input,
    });

    const recStatus = async (id: string) =>
      (
        await t.owner`select status, invalidated_reason from recommendation_versions where id = ${id}`
      )[0];

    beforeAll(async () => {
      t = await createTestDatabase(adminUrl!, 'familylife_safety');
      db = t.db;
      for (const [key, s] of Object.entries(sub)) {
        await as(s, (tx) => ensureCurrentUser(tx, `${key} (synthetic)`, true));
      }
      hh = await as(sub.owner, (tx) => createHousehold(tx, 'Synthetic safety household', true));
      await as(sub.outsider, (tx) => createHousehold(tx, 'Synthetic other household', true));
      const code = await as(sub.owner, (tx) => createInvitation(tx, hh));
      await as(sub.partner, (tx) => acceptInvitation(tx, code));
      mOwner = (await as(sub.owner, getCurrentUser))!.membership!.membershipId;
      mPartner = (await as(sub.partner, getCurrentUser))!.membership!.membershipId;

      // Ontology rows are owner-maintained; approve the nine IDs for these tests.
      await t.owner`update allergens set review_status = 'approved'`;
      iv['rice'] = await approvedLeaf('rice');
      iv['oil'] = await approvedLeaf('olive_oil');
      iv['cucumber'] = await approvedLeaf('cucumber');
      const salad = await curate(sub.curatorA, async (tx) => {
        await createIngredient(tx, 'ing:rice_salad', 'Rice salad (synthetic)');
        const v = await createIngredientVersion(tx, {
          ingredientId: 'ing:rice_salad',
          version: 1,
          kind: 'compound',
          compositionKnown: true,
          source: 'synthetic test fixture',
          components: [
            { ingredientVersionId: iv['rice']!, quantityGrams: 200 },
            { ingredientVersionId: iv['oil']!, quantityGrams: 10, optional: true },
          ],
        });
        await setReviewStatus(tx, 'ingredient_versions', v, 'in_review');
        return v;
      });
      await approveAll(salad);
      iv['salad'] = salad;
    }, 120_000);

    afterAll(async () => {
      await t?.drop();
    });

    describe('allergen ontology and catalog (M2-06, M2-07, M2-08, M2-22)', () => {
      it('seeds the nine US major allergen IDs with no peanut/tree-nut relationship (T-SAF-003)', async () => {
        const rows = await t.owner`select id, category from allergens order by id`;
        expect(rows.map((r) => r['id']).sort()).toEqual([...NINE].sort());
        expect(rows.every((r) => r['category'] === 'us_major')).toBe(true);
        expect(
          (await t.owner`select count(*)::int as n from allergen_relationships`)[0]!['n'],
        ).toBe(0);
      });

      it('a curator insert is always a draft, authored by the curator', async () => {
        const id = await curate(sub.curatorA, async (tx) => {
          await createIngredient(tx, 'ing:basil', 'Basil (synthetic)');
          const rows = await tx.execute(sql`
          insert into ingredient_versions (ingredient_id, version, kind, composition_known, source, review_status, created_by_user_id)
          values ('ing:basil', 1, 'leaf', true, 'synthetic', 'approved', ${randomUUID()})
          returning id::text as id`);
          return String((rows as unknown as Record<string, unknown>[])[0]!['id']);
        });
        const row = (
          await t.owner`
        select v.review_status, u.auth_user_id::text as author from ingredient_versions v
        join users u on u.id = v.created_by_user_id where v.id = ${id}`
        )[0]!;
        expect(row['review_status']).toBe('draft');
        expect(row['author']).toBe(sub.curatorA);
      });

      it('a curator cannot approve their own change; a different curator can (T-SEC-013)', async () => {
        const v = await curate(sub.curatorA, async (tx) => {
          await createIngredient(tx, 'ing:parsley', 'Parsley (synthetic)');
          const id = await createIngredientVersion(tx, {
            ingredientId: 'ing:parsley',
            version: 1,
            kind: 'leaf',
            compositionKnown: true,
            source: 'synthetic',
          });
          await setReviewStatus(tx, 'ingredient_versions', id, 'in_review');
          return id;
        });
        const self = await dbError(
          curate(sub.curatorA, (tx) => setReviewStatus(tx, 'ingredient_versions', v, 'approved')),
        );
        expect(self.code).toBe('42501');
        expect(self.message).toContain('different curator');
        await curate(sub.curatorB, (tx) =>
          setReviewStatus(tx, 'ingredient_versions', v, 'approved'),
        );
        const row = (
          await t.owner`
        select v.review_status, u.auth_user_id::text as reviewer from ingredient_versions v
        join users u on u.id = v.reviewed_by_user_id where v.id = ${v}`
        )[0]!;
        expect(row).toEqual({ review_status: 'approved', reviewer: sub.curatorB });
      });

      it('approved versions are immutable, status only moves forward, nothing is deleted (T-SAF-010)', async () => {
        const v = iv['rice']!;
        expect(
          (
            await dbError(
              curate(sub.curatorA, (tx) =>
                tx.execute(
                  sql`update ingredient_versions set categories = '{meat}' where id = ${v}`,
                ),
              ),
            )
          ).code,
        ).toBe('42501');
        expect(
          (
            await dbError(
              curate(sub.curatorB, (tx) => setReviewStatus(tx, 'ingredient_versions', v, 'draft')),
            )
          ).code,
        ).toBe('42501');
        expect(
          (
            await dbError(
              curate(sub.curatorA, (tx) =>
                tx.execute(sql`delete from ingredient_versions where id = ${v}`),
              ),
            )
          ).code,
        ).toBe('42501');
        expect(
          (
            await dbError(
              curate(sub.curatorA, (tx) =>
                tx.execute(sql`
        insert into ingredient_components (parent_version_id, component_version_id) values (${iv['salad']!}, ${iv['cucumber']!})`),
              ),
            )
          ).code,
        ).toBe('42501');
        expect(
          (
            await dbError(
              curate(sub.curatorA, (tx) =>
                tx.execute(
                  sql`delete from ingredient_components where parent_version_id = ${iv['salad']!}`,
                ),
              ),
            )
          ).code,
        ).toBe('42501');
      });

      it('stale evidence cannot become current again', async () => {
        const e = await curate(sub.curatorA, (tx) =>
          addAllergenEvidence(tx, {
            ingredientVersionId: iv['cucumber']!,
            allergenId: 'milk',
            basis: 'INHERENT',
            state: 'NO_KNOWN_PRESENCE',
            source: 'synthetic',
            version: 2,
          }),
        );
        await curate(sub.curatorA, (tx) => markEvidenceStale(tx, e));
        expect(
          (
            await dbError(
              curate(sub.curatorA, (tx) =>
                tx.execute(
                  sql`update ingredient_allergen_evidence set stale = false where id = ${e}`,
                ),
              ),
            )
          ).code,
        ).toBe('42501');
      });

      it('every catalog write is audited (T-SEC-019)', async () => {
        const rows = await t.owner`
        select action, details from audit_events where subject_table = 'ingredient_versions' and subject_id = ${iv['rice']!}
        order by occurred_at`;
        expect(rows.map((r) => r['action'])).toEqual([
          'catalog.insert',
          'catalog.update',
          'catalog.update',
        ]);
        expect(rows.at(-1)!['details']).toMatchObject({ from: 'in_review', to: 'approved' });
      });

      it('other roles cannot write the catalog; reserved tables have no ingestion path (T-SAF-012, T-SAF-013)', async () => {
        expect(
          (
            await dbError(
              as(sub.owner, (tx) =>
                tx.execute(sql`insert into ingredients (id, label) values ('ing:x', 'x')`),
              ),
            )
          ).code,
        ).toBe('42501');
        expect(
          (
            await dbError(
              withPublisherTransaction(db, { sub: sub.owner }, (tx) =>
                tx.execute(sql`insert into ingredients (id, label) values ('ing:y', 'y')`),
              ),
            )
          ).code,
        ).toBe('42501');
        for (const role of [as, curate]) {
          expect(
            (
              await dbError(
                role(sub.curatorA, (tx) =>
                  tx.execute(sql`
          insert into product_formulations (ingredient_id, manufacturer, product_name, captured_at) values ('ing:rice', 'm', 'p', now())`),
                ),
              )
            ).code,
          ).toBe('42501');
          expect(
            (
              await dbError(
                role(sub.curatorA, (tx) =>
                  tx.execute(sql`
          insert into cross_contact_evidence (ingredient_version_id, allergen_id, state, source, captured_at)
          values (${iv['rice']!}, 'milk', 'NO_KNOWN_PRESENCE', 's', now())`),
                ),
              )
            ).code,
          ).toBe('42501');
        }
      });

      it('a curator cannot approve their own relationship row', async () => {
        await t.owner`insert into allergens (id, label, category, review_status) values ('almond', 'Almond', 'specific', 'approved')`;
        await curate(sub.curatorA, (tx) => addAllergenRelationship(tx, 'almond', 'tree_nuts'));
        expect(
          (
            await dbError(
              curate(sub.curatorA, (tx) =>
                tx
                  .execute(
                    sql`
        update allergen_relationships set review_status = 'in_review' where child_id = 'almond'`,
                  )
                  .then(() =>
                    tx.execute(
                      sql`update allergen_relationships set review_status = 'approved' where child_id = 'almond'`,
                    ),
                  ),
              ),
            )
          ).code,
        ).toBe('42501');
      });

      it('the snapshot loader returns exact approved versions the resolver can expand', async () => {
        const input = await buildInput([iv['salad']!]);
        expect(Object.keys(input.catalog.versions).sort()).toEqual(
          [iv['oil']!, iv['rice']!, iv['salad']!].sort(),
        );
        expect(input.evidence).toHaveLength(NINE.length * 2);
        const graph = resolveIngredientGraph({
          roots: [iv['salad']!],
          catalog: input.catalog,
          limits: input.policy.graphLimits,
        });
        expect(isComplete(graph)).toBe(true);
        expect(graph.leaves.sort()).toEqual([iv['oil']!, iv['rice']!].sort());
        expect(input.policy.version).toBe('policy-draft-2026-12-09');
      });
    });

    describe('publication gate (M2-15, M2-16, M2-19)', () => {
      it('publishes a PASS atomically with a validation record and an audit event (T-SAF-034)', async () => {
        const input = await buildInput([iv['salad']!]);
        const req = request(input);
        const out = await publishValidated(db, { sub: sub.owner }, req, syntheticPass(input));
        expect(out).toMatchObject({ published: true, replayed: false });
        if (!out.published) return;
        const vr = (
          await t.owner`select outcome, input_digest, household_safety_revision from validation_records where id = ${out.validationRecordId}`
        )[0]!;
        expect(vr['outcome']).toBe('PASS');
        expect(vr['input_digest']).toBe(computeInputDigest(input));
        expect(Number(vr['household_safety_revision'])).toBe(input.householdSafetyRevision);
        expect((await recStatus(out.recommendationId))!['status']).toBe('current');
        expect(
          (
            await t.owner`select count(*)::int as n from audit_events where action = 'recommendation.published' and subject_id = ${out.recommendationId}`
          )[0]!['n'],
        ).toBe(1);

        const again = await publishValidated(db, { sub: sub.owner }, req, syntheticPass(input));
        expect(again).toEqual({ ...out, replayed: true });
        expect(
          (
            await t.owner`select count(*)::int as n from recommendation_versions where idempotency_key = ${req.idempotencyKey}`
          )[0]!['n'],
        ).toBe(1);
      });

      it('a second publication for the slot supersedes the first', async () => {
        const input = await buildInput([iv['rice']!], 0.6);
        const first = await publishValidated(
          db,
          { sub: sub.owner },
          request(input, 'slot-supersede'),
          syntheticPass(input),
        );
        const second = await publishValidated(
          db,
          { sub: sub.partner },
          request(input, 'slot-supersede'),
          syntheticPass(input),
        );
        if (!first.published || !second.published) throw new Error('expected both to publish');
        expect((await recStatus(first.recommendationId))!['status']).toBe('superseded');
        expect((await recStatus(second.recommendationId))!['status']).toBe('current');
      });

      it('a result other than PASS publishes nothing and is recorded as a safety event', async () => {
        const input = await buildInput([iv['salad']!]);
        const before = (await t.owner`select count(*)::int as n from recommendation_versions`)[0]![
          'n'
        ];
        const out = await publishPlan(db, { sub: sub.owner }, request(input, 'slot-block'));
        expect(out.published).toBe(false);
        if (out.published) return;
        expect(out.reasonCodes).toContain('PUB_NOT_PASS');
        expect(
          (await t.owner`select count(*)::int as n from recommendation_versions`)[0]!['n'],
        ).toBe(before);
        const ev =
          await t.owner`select reason_codes from safety_events where kind = 'publication_blocked' order by created_at desc limit 1`;
        expect(ev[0]!['reason_codes']).toContain('PUB_NOT_PASS');
      });

      it('a result that does not match its input is rejected', async () => {
        const input = await buildInput([iv['salad']!]);
        const result = syntheticPass(input);
        const tampered = {
          ...input,
          meals: [{ ...input.meals[0]!, portions: [{ dinerId: mOwner, batchFraction: 1 }] }],
        };
        const out = await publishValidated(db, { sub: sub.owner }, request(tampered), result);
        expect(out).toEqual({ published: false, reasonCodes: ['PUB_DIGEST_MISMATCH'] });
      });

      it('a profile change after validation gives PUB_PROFILE_CHANGED (T-SAF-021)', async () => {
        const input = await buildInput([iv['salad']!]);
        await as(sub.partner, (tx) =>
          recordScreening(tx, {
            householdId: hh,
            subject: { kind: 'adult', membershipId: mPartner },
            confirmedByMembershipId: mPartner,
            completed: true,
            conflicting: false,
            allergyStatus: 'NONE_REPORTED',
            allergenIds: [],
            customAllergens: [],
            ambiguousDeclarations: [],
            medicalRestrictions: [],
          }),
        );
        const out = await publishValidated(
          db,
          { sub: sub.owner },
          request(input),
          syntheticPass(input),
        );
        expect(out).toEqual({ published: false, reasonCodes: ['PUB_PROFILE_CHANGED'] });
      });

      it('a concurrent profile change committing during publication makes it fail (T-SAF-021, interleaved)', async () => {
        const input = await buildInput([iv['salad']!]);
        const second = postgres(t.url, { max: 1, onnotice: () => undefined });
        const watcher = postgres(t.url, { max: 1, onnotice: () => undefined });
        const db2 = drizzle(second, { schema }) as unknown as Database;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        let inserted!: () => void;
        const didInsert = new Promise<void>((resolve) => (inserted = resolve));
        try {
          const holder = withUserTransaction(db2, { sub: sub.owner }, async (tx) => {
            await addDependent(tx, hh, 'Synthetic child', '4-8');
            inserted();
            await gate;
          });
          await didInsert;
          const publishing = publishValidated(
            db,
            { sub: sub.owner },
            request(input),
            syntheticPass(input),
          );
          // Wait until the publication is blocked on the household safety row.
          for (let i = 0; i < 100; i += 1) {
            const waiting =
              await watcher`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
            if (Number(waiting[0]!['n']) > 0) break;
            await new Promise((r) => setTimeout(r, 50));
          }
          release();
          await holder;
          expect(await publishing).toEqual({
            published: false,
            reasonCodes: ['PUB_PROFILE_CHANGED'],
          });
        } finally {
          await second.end();
          await watcher.end();
        }
      });

      it('a stale catalog version or new evidence gives PUB_VERSION_STALE', async () => {
        const input = await buildInput([iv['cucumber']!]);
        await curate(sub.curatorA, (tx) =>
          addAllergenEvidence(tx, {
            ingredientVersionId: iv['cucumber']!,
            allergenId: 'sesame',
            basis: 'INHERENT',
            state: 'UNKNOWN',
            source: 'synthetic',
            version: 3,
          }),
        );
        const out = await publishValidated(
          db,
          { sub: sub.owner },
          request(input),
          syntheticPass(input),
        );
        expect(out).toEqual({ published: false, reasonCodes: ['PUB_VERSION_STALE'] });
      });

      it('kill switches stop publication; switch changes are audited (T-SAF-037)', async () => {
        const input = await buildInput([iv['rice']!]);
        for (const s of [
          { switchId: 'KS-PUBLISH', householdId: null },
          { switchId: 'KS-HOUSEHOLD', householdId: hh },
        ]) {
          await curate(sub.curatorA, (tx) =>
            setKillSwitch(tx, { ...s, active: true, reason: 'synthetic drill' }),
          );
          const out = await publishValidated(
            db,
            { sub: sub.owner },
            request(input),
            syntheticPass(input),
          );
          expect(out).toEqual({ published: false, reasonCodes: ['SYS_KILL_SWITCH_ACTIVE'] });
          await curate(sub.curatorA, (tx) =>
            setKillSwitch(tx, { ...s, active: false, reason: 'drill over' }),
          );
        }
        const audits =
          await t.owner`select action from audit_events where subject_table = 'kill_switches' order by occurred_at`;
        expect(audits.map((a) => a['action'])).toEqual([
          'kill_switch.activated',
          'kill_switch.deactivated',
          'kill_switch.activated',
          'kill_switch.deactivated',
        ]);
        expect(
          (
            await dbError(
              as(sub.owner, (tx) =>
                setKillSwitch(tx, {
                  switchId: 'KS-ALL',
                  householdId: null,
                  active: false,
                  reason: 'x',
                }),
              ),
            )
          ).code,
        ).toBe('42501');
      });

      it('a non-member cannot publish for the household', async () => {
        const input = await buildInput([iv['rice']!]);
        const out = await publishValidated(
          db,
          { sub: sub.outsider },
          request(input),
          syntheticPass(input),
        );
        expect(out.published).toBe(false);
      });

      it('a lock held past the timeout gives SYS_TIMEOUT and publishes nothing (T-SAF-024)', async () => {
        const input = await buildInput([iv['rice']!]);
        const second = postgres(t.url, { max: 1, onnotice: () => undefined });
        try {
          await second.begin(async (tx) => {
            await tx`select revision from household_safety_state where household_id = ${hh} for update`;
            const req = request(input);
            const out = await publishValidated(db, { sub: sub.owner }, req, syntheticPass(input), {
              timeoutMs: 300,
            });
            expect(out).toEqual({ published: false, reasonCodes: ['SYS_TIMEOUT'] });
            expect(
              (
                await t.owner`select count(*)::int as n from recommendation_versions where idempotency_key = ${req.idempotencyKey}`
              )[0]!['n'],
            ).toBe(0);
          });
        } finally {
          await second.end();
        }
      });

      it('an unreachable database gives SYS_DB_UNAVAILABLE (T-SAF-024)', async () => {
        const input = await buildInput([iv['rice']!]);
        const down = createDatabase('postgres://nobody:nothing@127.0.0.1:1/none');
        try {
          const out = await publishPlan(down.db, { sub: sub.owner }, request(input));
          expect(out).toEqual({ published: false, reasonCodes: ['SYS_DB_UNAVAILABLE'] });
        } finally {
          await down.close();
        }
      });

      it('only the publisher inserts validation records and recommendations (T-SEC-006)', async () => {
        const vrInsert = sql`
        insert into validation_records (household_id, outcome, reason_codes, evidence_refs, policy_version, input_digest,
          engine_version, checks, bound, household_safety_revision, requested_by_user_id)
        values (${hh}, 'PASS', '{}', '[]', 'p', ${'a'.repeat(64)}, 'e', '[]', '{}', 0, app.current_user_id())`;
        expect((await dbError(as(sub.owner, (tx) => tx.execute(vrInsert)))).code).toBe('42501');
        expect((await dbError(curate(sub.curatorA, (tx) => tx.execute(vrInsert)))).code).toBe(
          '42501',
        );
        expect(
          (
            await dbError(
              as(sub.owner, (tx) =>
                tx.execute(sql`
        insert into recommendation_versions (household_id, plan_slot, validation_record_id, validation_outcome, content,
          ingredient_version_ids, household_safety_revision, policy_version, idempotency_key)
        values (${hh}, 's', ${randomUUID()}, 'PASS', '{}', '{}', 0, 'p', ${randomUUID()})`),
              ),
            )
          ).code,
        ).toBe('42501');
      });

      it('a recommendation can never reference a BLOCK validation record', async () => {
        const blocked = await withPublisherTransaction(db, { sub: sub.owner }, async (tx) => {
          const rows = await tx.execute(sql`
          insert into validation_records (household_id, outcome, reason_codes, evidence_refs, policy_version, input_digest,
            engine_version, checks, bound, household_safety_revision, requested_by_user_id)
          values (${hh}, 'BLOCK', '{ALG_PRESENT}', '[]', 'policy-draft-2026-12-09', ${'b'.repeat(64)}, 'e', '[]', '{}', 0, app.current_user_id())
          returning id::text as id`);
          return String((rows as unknown as Record<string, unknown>[])[0]!['id']);
        });
        const insertRec = (outcome: string) =>
          withPublisherTransaction(db, { sub: sub.owner }, (tx) =>
            tx.execute(sql`
          insert into recommendation_versions (household_id, plan_slot, validation_record_id, validation_outcome, content,
            ingredient_version_ids, household_safety_revision, policy_version, idempotency_key)
          values (${hh}, 'blocked-slot', ${blocked}, ${outcome}::validation_outcome, '{}', '{}', 0, 'policy-draft-2026-12-09', ${randomUUID()})`),
          );
        // Refused by the matching trigger (23514) before the composite foreign key (23503).
        expect(['23503', '23514']).toContain((await dbError(insertRec('PASS'))).code);
        expect((await dbError(insertRec('BLOCK'))).code).toBe('23514');
      });

      it('published recommendations are immutable and never return to current', async () => {
        const input = await buildInput([iv['rice']!]);
        const out = await publishValidated(
          db,
          { sub: sub.owner },
          request(input, 'slot-immutable'),
          syntheticPass(input),
        );
        if (!out.published) throw new Error('expected publish');
        const pub = <T>(fn: (tx: UserTransaction) => Promise<T>) =>
          withPublisherTransaction(db, { sub: sub.owner }, fn);
        expect(
          (
            await dbError(
              pub((tx) =>
                tx.execute(
                  sql`update recommendation_versions set content = '{}' where id = ${out.recommendationId}`,
                ),
              ),
            )
          ).code,
        ).toBe('42501');
        await pub((tx) =>
          tx.execute(
            sql`update recommendation_versions set status = 'invalidated' where id = ${out.recommendationId}`,
          ),
        );
        expect(
          (
            await dbError(
              pub((tx) =>
                tx.execute(
                  sql`update recommendation_versions set status = 'current' where id = ${out.recommendationId}`,
                ),
              ),
            )
          ).code,
        ).toBe('42501');
      });
    });

    describe('invalidation and delivery-time recheck (M2-17, M2-18)', () => {
      async function publishFresh(slot: string, roots = [iv['rice']!]) {
        const input = await buildInput(roots);
        const out = await publishValidated(
          db,
          { sub: sub.owner },
          request(input, slot),
          syntheticPass(input),
        );
        if (!out.published) throw new Error(`expected publish, got ${JSON.stringify(out)}`);
        return out.recommendationId;
      }
      const read = (who: string, surface: 'screen' | 'notification' = 'screen') =>
        as(who, (tx) =>
          readDeliverableRecommendations(tx, { householdId: hh, surface, eligibility: 'PASS' }),
        );

      it('delivers a current recommendation to household members only', async () => {
        const id = await publishFresh('slot-read');
        expect((await read(sub.owner)).delivered.map((d) => d.id)).toContain(id);
        expect((await read(sub.partner)).delivered.map((d) => d.id)).toContain(id);
        const outsider = await read(sub.outsider);
        expect(outsider.delivered).toEqual([]);
      });

      it('a household kill switch holds delivery without deleting anything (T-SAF-037)', async () => {
        const id = await publishFresh('slot-ks');
        await curate(sub.curatorA, (tx) =>
          setKillSwitch(tx, {
            switchId: 'KS-HOUSEHOLD',
            householdId: hh,
            active: true,
            reason: 'synthetic drill',
          }),
        );
        const held = await read(sub.owner);
        expect(held.delivered).toEqual([]);
        expect(held.withheld.find((w) => w.id === id)?.reasonCodes).toEqual([
          'SYS_KILL_SWITCH_ACTIVE',
        ]);
        await curate(sub.curatorA, (tx) =>
          setKillSwitch(tx, {
            switchId: 'KS-HOUSEHOLD',
            householdId: hh,
            active: false,
            reason: 'drill over',
          }),
        );
        expect((await read(sub.owner)).delivered.map((d) => d.id)).toContain(id);
      });

      it('KS-DELIVERY holds notifications but not the screen', async () => {
        const id = await publishFresh('slot-ksd');
        await curate(sub.curatorA, (tx) =>
          setKillSwitch(tx, {
            switchId: 'KS-DELIVERY',
            householdId: null,
            active: true,
            reason: 'synthetic drill',
          }),
        );
        expect((await read(sub.owner, 'notification')).delivered.map((d) => d.id)).not.toContain(
          id,
        );
        expect((await read(sub.owner, 'screen')).delivered.map((d) => d.id)).toContain(id);
        await curate(sub.curatorA, (tx) =>
          setKillSwitch(tx, {
            switchId: 'KS-DELIVERY',
            householdId: null,
            active: false,
            reason: 'drill over',
          }),
        );
      });

      it('a profile change invalidates in the same transaction; a rollback invalidates nothing (T-SAF-036)', async () => {
        const id = await publishFresh('slot-inv');
        const before = await as(sub.owner, (tx) => getHouseholdSafetyRevision(tx, hh));
        await expect(
          as(sub.owner, async (tx) => {
            await addDependent(tx, hh, 'Rolled back child', '1-3');
            throw new Error('roll back');
          }),
        ).rejects.toThrow('roll back');
        expect((await recStatus(id))!['status']).toBe('current');
        expect(await as(sub.owner, (tx) => getHouseholdSafetyRevision(tx, hh))).toBe(before);

        await as(sub.owner, (tx) => addDependent(tx, hh, 'Synthetic toddler', '1-3'));
        expect(await recStatus(id)).toEqual({
          status: 'invalidated',
          invalidated_reason: 'diner_set_changed',
        });
        expect(await as(sub.owner, (tx) => getHouseholdSafetyRevision(tx, hh))).toBeGreaterThan(
          before!,
        );
        expect((await read(sub.owner)).delivered.map((d) => d.id)).not.toContain(id);
      });

      it('revoking an ingredient version invalidates every recommendation that used it (T-SAF-035)', async () => {
        const id = await publishFresh('slot-revoke', [iv['salad']!]);
        await curate(sub.curatorB, (tx) =>
          setReviewStatus(tx, 'ingredient_versions', iv['oil']!, 'revoked'),
        );
        expect(await recStatus(id)).toEqual({
          status: 'invalidated',
          invalidated_reason: 'ingredient_withdrawn',
        });
        expect((await read(sub.owner)).delivered.map((d) => d.id)).not.toContain(id);
      });

      it('a recommendation bound to an older revision is withheld even if still marked current', async () => {
        const id = await publishFresh('slot-old-rev');
        // Simulate a missed invalidation: bump the revision as the owner role without the trigger path.
        await t.owner`update household_safety_state set revision = revision + 1 where household_id = ${hh}`;
        const out = await read(sub.owner);
        expect(out.delivered.map((d) => d.id)).not.toContain(id);
        expect(out.withheld.find((w) => w.id === id)?.reasonCodes).toEqual([
          'DLV_ELIGIBILITY_CHANGED',
        ]);
      });
    });
  },
);
