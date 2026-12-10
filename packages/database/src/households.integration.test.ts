/**
 * Integration tests for migration 0002 (household onboarding functions, guardian policy fix)
 * and the households data access module. Synthetic data only. Skipped unless
 * TEST_DATABASE_ADMIN_URL is set (see docs/deploy/LOCAL.md).
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withUserTransaction, type Database, type UserTransaction } from './client';
import {
  addDependent,
  createHousehold,
  ensureCurrentUser,
  getCurrentUser,
  getHouseholdLastChange,
  getHouseholdSafetyView,
  getScreeningDetail,
  hasCurrentConsent,
  recordConsent,
  recordScreening,
  type ScreeningInput,
} from './households';
import { createTestDatabase, type TestDatabase } from './test-database';

const adminUrl = process.env['TEST_DATABASE_ADMIN_URL'];

/** Postgres error code and message from a Drizzle-wrapped error. */
async function dbError(promise: Promise<unknown>): Promise<{ code: string; message: string }> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, 'expected the database to refuse the statement').toBeInstanceOf(Error);
  const cause = (error as Error & { cause?: unknown }).cause as
    { code?: string; message?: string } | undefined;
  return { code: String(cause?.code), message: String(cause?.message) };
}

describe.skipIf(!adminUrl)('household onboarding (migration 0002)', () => {
  let t: TestDatabase;
  let db: Database;
  const sub = { alex: randomUUID(), blair: randomUUID(), casey: randomUUID() };
  const as = <T>(who: string, fn: (tx: UserTransaction) => Promise<T>) =>
    withUserTransaction(db, { sub: who }, fn);

  let hh1 = '';
  let hh2 = '';
  let mAlex = '';
  let mBlair = '';
  let mCasey = '';
  let kid = '';

  const none = (
    householdId: string,
    subject: ScreeningInput['subject'],
    by: string,
  ): ScreeningInput => ({
    householdId,
    subject,
    confirmedByMembershipId: by,
    completed: true,
    conflicting: false,
    allergyStatus: 'NONE_REPORTED',
    allergenIds: [],
    customAllergens: [],
    ambiguousDeclarations: [],
    medicalRestrictions: [],
  });

  beforeAll(async () => {
    t = await createTestDatabase(adminUrl!, 'familylife_hh');
    db = t.db;
  }, 60_000);

  afterAll(async () => {
    await t?.drop();
  });

  it('ensure_current_user creates the user once and refuses a request without identity', async () => {
    const first = await as(sub.alex, (tx) => ensureCurrentUser(tx, ' Alex (synthetic) ', true));
    const again = await as(sub.alex, (tx) => ensureCurrentUser(tx, 'Renamed', true));
    expect(again).toBe(first);
    const me = await as(sub.alex, (tx) => getCurrentUser(tx));
    expect(me).toMatchObject({ userId: first, displayName: 'Alex (synthetic)', membership: null });

    const noClaims = await dbError(
      db.transaction(async (tx) => {
        await tx.execute(sql`set local role app_user`);
        await tx.execute(sql`select app.ensure_current_user('x', true)`);
      }),
    );
    expect(noClaims.code).toBe('42501');

    const badName = await dbError(as(randomUUID(), (tx) => ensureCurrentUser(tx, '   ', true)));
    expect(badName.code).toBe('22023');
  });

  it('create_household makes the caller owner, audits it, and allows only one household', async () => {
    await as(sub.blair, (tx) => ensureCurrentUser(tx, 'Blair (synthetic)', true));
    await as(sub.casey, (tx) => ensureCurrentUser(tx, 'Casey (synthetic)', true));
    hh1 = await as(sub.alex, (tx) => createHousehold(tx, 'Synthetic household 1', true));
    hh2 = await as(sub.casey, (tx) => createHousehold(tx, 'Synthetic household 2', true));

    const me = await as(sub.alex, (tx) => getCurrentUser(tx));
    expect(me?.membership).toMatchObject({ householdId: hh1, role: 'owner' });
    mAlex = me!.membership!.membershipId;
    mCasey = (await as(sub.casey, (tx) => getCurrentUser(tx)))!.membership!.membershipId;

    const audit = await t.owner`select action from audit_events where subject_id = ${hh1}`;
    expect(audit.map((r) => r['action'])).toEqual(['household.created']);

    const twice = await dbError(as(sub.alex, (tx) => createHousehold(tx, 'Another', true)));
    expect(twice.code).toBe('23505');
    const badName = await dbError(as(sub.blair, (tx) => createHousehold(tx, '', true)));
    expect(badName.code).toBe('22023');
    const nobody = await dbError(as(randomUUID(), (tx) => createHousehold(tx, 'Ghost', true)));
    expect(nobody.code).toBe('42501');

    // Partner joins household 1. Invitations are not built yet, so seed as the owner role.
    const [blairUser] = await t.owner`select id from users where auth_user_id = ${sub.blair}`;
    const [m] = await t.owner`insert into memberships (household_id, user_id, role)
      values (${hh1}, ${blairUser!['id']}, 'adult') returning id`;
    mBlair = String(m!['id']);
  });

  it('add_dependent lets a household adult add a child as guardian; outsiders are refused', async () => {
    kid = await as(sub.alex, (tx) => addDependent(tx, hh1, 'Kid A', '4-8'));
    const guardians =
      await t.owner`select membership_id from dependent_guardians where dependent_id = ${kid}`;
    expect(guardians.map((r) => r['membership_id'])).toEqual([mAlex]);

    const outsider = await dbError(as(sub.casey, (tx) => addDependent(tx, hh1, 'Intruder', '4-8')));
    expect(outsider.code).toBe('42501');
    const badNick = await dbError(as(sub.alex, (tx) => addDependent(tx, hh1, ' ', '4-8')));
    expect(badNick.code).toBe('22023');
  });

  it('a guardian must be an adult of the dependent’s own household (policy fix)', async () => {
    const crossHousehold = await dbError(
      as(sub.alex, (tx) =>
        tx.execute(
          sql`insert into dependent_guardians (dependent_id, membership_id) values (${kid}::uuid, ${mCasey}::uuid)`,
        ),
      ),
    );
    expect(crossHousehold.message).toMatch(/row-level security/);

    // The partner, an adult of the same household, may be added as a second guardian.
    await as(sub.alex, (tx) =>
      tx.execute(
        sql`insert into dependent_guardians (dependent_id, membership_id) values (${kid}::uuid, ${mBlair}::uuid)`,
      ),
    );
  });

  it('household_safety_view lists every diner for members, withholds medical kinds, and is empty for outsiders', async () => {
    await as(sub.alex, (tx) =>
      recordScreening(tx, {
        ...none(hh1, { kind: 'adult', membershipId: mAlex }, mAlex),
        medicalRestrictions: ['CELIAC'],
      }),
    );
    const view = await as(sub.blair, (tx) => getHouseholdSafetyView(tx, hh1));
    expect(view.map((d) => [d.subjectKind, d.displayName])).toEqual([
      ['adult', 'Alex (synthetic)'],
      ['adult', 'Blair (synthetic)'],
      ['dependent', 'Kid A'],
    ]);
    const alex = view.find((d) => d.subjectId === mAlex)!;
    expect(alex.screening?.hasMedicalRestriction).toBe(true);
    expect(JSON.stringify(alex)).not.toMatch(/CELIAC/);
    expect(view.find((d) => d.subjectId === mBlair)?.screening).toBeNull();
    expect(view.find((d) => d.subjectId === kid)?.guardianIds.sort()).toEqual(
      [mAlex, mBlair].sort(),
    );

    expect(await as(sub.casey, (tx) => getHouseholdSafetyView(tx, hh1))).toEqual([]);
    expect(await as(sub.alex, (tx) => getHouseholdSafetyView(tx, hh2))).toEqual([]);
    expect(await as(sub.casey, (tx) => getHouseholdLastChange(tx, hh1))).toBeNull();
  });

  it('screening versions increment, are audited without health values, and only self or guardian sees detail', async () => {
    const second = await as(sub.alex, (tx) =>
      recordScreening(tx, none(hh1, { kind: 'adult', membershipId: mAlex }, mAlex)),
    );
    expect(second.version).toBe(2);
    const detail = await as(sub.alex, (tx) =>
      getScreeningDetail(tx, { kind: 'adult', membershipId: mAlex }),
    );
    expect(detail).toMatchObject({
      version: 2,
      allergyStatus: 'NONE_REPORTED',
      medicalRestrictions: [],
    });
    expect(
      await as(sub.blair, (tx) => getScreeningDetail(tx, { kind: 'adult', membershipId: mAlex })),
    ).toBeNull();

    const [event] =
      await t.owner`select action, details from audit_events where subject_id = ${second.id}`;
    expect(event?.['action']).toBe('screening.recorded');
    expect(event?.['details']).toEqual({ version: 2 });

    // Blair is a guardian of Kid A (added above), so Blair may record and read the child's screening.
    await as(sub.blair, (tx) =>
      recordScreening(tx, {
        ...none(hh1, { kind: 'dependent', dependentId: kid }, mBlair),
        allergyStatus: 'KNOWN',
        allergenIds: ['sesame', 'peanut', 'peanut'],
      }),
    );
    const kidDetail = await as(sub.alex, (tx) =>
      getScreeningDetail(tx, { kind: 'dependent', dependentId: kid }),
    );
    expect(kidDetail?.allergenIds).toEqual(['peanut', 'sesame']);
  });

  it('household_last_change moves on restriction changes and new diners, not on reconfirmation', async () => {
    const before = await as(sub.alex, (tx) => getHouseholdLastChange(tx, hh1));
    expect(before).not.toBeNull();

    // Same content as Alex's version 2: a reconfirmation, not a change.
    await as(sub.alex, (tx) =>
      recordScreening(tx, none(hh1, { kind: 'adult', membershipId: mAlex }, mAlex)),
    );
    expect(await as(sub.alex, (tx) => getHouseholdLastChange(tx, hh1))).toEqual(before);

    // Changed content moves the marker.
    await as(sub.alex, (tx) =>
      recordScreening(tx, {
        ...none(hh1, { kind: 'adult', membershipId: mAlex }, mAlex),
        allergyStatus: 'SUSPECTED',
      }),
    );
    const afterChange = await as(sub.alex, (tx) => getHouseholdLastChange(tx, hh1));
    expect(afterChange!.getTime()).toBeGreaterThan(before!.getTime());

    // A new diner moves it again.
    await as(sub.blair, (tx) => addDependent(tx, hh1, 'Kid B', '9-13'));
    const afterDiner = await as(sub.alex, (tx) => getHouseholdLastChange(tx, hh1));
    expect(afterDiner!.getTime()).toBeGreaterThan(afterChange!.getTime());
  });

  it('consents are recorded per adult and read back only by that adult', async () => {
    await as(sub.alex, (tx) => recordConsent(tx, mAlex, 'beta_demo_notice', 'draft-1'));
    expect(
      await as(sub.alex, (tx) => hasCurrentConsent(tx, mAlex, 'beta_demo_notice', 'draft-1')),
    ).toBe(true);
    expect(
      await as(sub.alex, (tx) => hasCurrentConsent(tx, mAlex, 'beta_demo_notice', 'draft-2')),
    ).toBe(false);
    expect(
      await as(sub.blair, (tx) => hasCurrentConsent(tx, mAlex, 'beta_demo_notice', 'draft-1')),
    ).toBe(false);
    const forOther = await dbError(
      as(sub.blair, (tx) => recordConsent(tx, mAlex, 'beta_demo_notice', 'draft-1')),
    );
    expect(forOther.message).toMatch(/row-level security/);
  });

  it('the new functions are executable by app_user only', async () => {
    const rows = await t.owner`
      select r.rolname, p.proname, has_function_privilege(r.rolname, p.oid, 'execute') as can
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        cross join (values ('app_user'), ('publisher'), ('curator'), ('worker')) as r(rolname)
       where n.nspname = 'app'
         and p.proname in ('ensure_current_user', 'create_household', 'add_dependent',
                           'household_safety_view', 'household_last_change')`;
    expect(rows).toHaveLength(20);
    for (const row of rows) expect(row['can']).toBe(row['rolname'] === 'app_user');
  });
});
