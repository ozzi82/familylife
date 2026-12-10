/**
 * Invitations (M1-16, T-SEC-018) and removals (migration 0003). Synthetic data only.
 * Skipped unless TEST_DATABASE_ADMIN_URL is set.
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withUserTransaction, type Database, type UserTransaction } from './client';
import {
  acceptInvitation,
  addDependent,
  createHousehold,
  createInvitation,
  ensureCurrentUser,
  getCurrentUser,
  getHouseholdLastChange,
  listOpenInvitations,
  removeDependent,
  removeMember,
  revokeInvitation,
} from './households';
import { createTestDatabase, type TestDatabase } from './test-database';

const adminUrl = process.env['TEST_DATABASE_ADMIN_URL'];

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

describe.skipIf(!adminUrl)('invitations and removals (migration 0003)', () => {
  let t: TestDatabase;
  let db: Database;
  const sub = {
    owner: randomUUID(),
    partner: randomUUID(),
    third: randomUUID(),
    outsider: randomUUID(),
    late: randomUUID(),
  };
  const as = <T>(who: string, fn: (tx: UserTransaction) => Promise<T>) =>
    withUserTransaction(db, { sub: who }, fn);
  let hh = '';
  let mPartner = '';

  beforeAll(async () => {
    t = await createTestDatabase(adminUrl!, 'familylife_inv');
    db = t.db;
    for (const [key, s] of Object.entries(sub)) {
      await as(s, (tx) => ensureCurrentUser(tx, `${key} (synthetic)`, true));
    }
    hh = await as(sub.owner, (tx) => createHousehold(tx, 'Synthetic invite household', true));
    await as(sub.outsider, (tx) => createHousehold(tx, 'Synthetic other household', true));
  }, 60_000);

  afterAll(async () => {
    await t?.drop();
  });

  it('only the owner creates invitations, and only a hash of the code is stored', async () => {
    const code = await as(sub.owner, (tx) => createInvitation(tx, hh));
    expect(code).toMatch(/^[0-9A-F]{20}$/);
    const stored = await t.owner`select code_hash from household_invitations`;
    expect(stored).toHaveLength(1);
    expect(stored[0]!['code_hash']).not.toContain(code);
    expect(JSON.stringify(stored)).not.toContain(code);

    expect((await dbError(as(sub.outsider, (tx) => createInvitation(tx, hh)))).code).toBe('42501');
    expect((await dbError(as(randomUUID(), (tx) => createInvitation(tx, hh)))).code).toBe('42501');
  });

  it('a partner joins as an adult with a valid code, however it is typed; the code then stops working', async () => {
    const code = await as(sub.owner, (tx) => createInvitation(tx, hh));
    const typed = `${code.slice(0, 5).toLowerCase()}-${code.slice(5, 10)} ${code.slice(10)}`;
    expect(await as(sub.partner, (tx) => acceptInvitation(tx, typed))).toBe(hh);
    const me = await as(sub.partner, (tx) => getCurrentUser(tx));
    expect(me?.membership).toMatchObject({ householdId: hh, role: 'adult' });
    mPartner = me!.membership!.membershipId;

    const reuse = await dbError(as(sub.third, (tx) => acceptInvitation(tx, code)));
    expect(reuse.code).toBe('22023');
    const audit =
      await t.owner`select action from audit_events where household_id = ${hh} order by occurred_at`;
    expect(audit.map((r) => r['action'])).toContain('invitation.accepted');
  });

  it('unknown, expired and revoked codes all fail with the same neutral error', async () => {
    const unknown = await dbError(
      as(sub.third, (tx) => acceptInvitation(tx, 'ABCDEABCDEABCDEABCDE')),
    );

    const expiredCode = await as(sub.owner, (tx) => createInvitation(tx, hh));
    await t.owner`update household_invitations set expires_at = now() - interval '1 minute'
      where accepted_at is null and revoked_at is null`;
    const expired = await dbError(as(sub.third, (tx) => acceptInvitation(tx, expiredCode)));

    const revokedCode = await as(sub.owner, (tx) => createInvitation(tx, hh));
    const [open] = await as(sub.owner, (tx) => listOpenInvitations(tx, hh));
    expect((await dbError(as(sub.partner, (tx) => revokeInvitation(tx, open!.id)))).code).toBe(
      '42501',
    );
    await as(sub.owner, (tx) => revokeInvitation(tx, open!.id));
    const revoked = await dbError(as(sub.third, (tx) => acceptInvitation(tx, revokedCode)));

    for (const e of [unknown, expired, revoked]) {
      expect(e).toEqual({ code: '22023', message: 'invitation not valid' });
    }
    const empty = await dbError(as(sub.third, (tx) => acceptInvitation(tx, '')));
    expect(empty.code).toBe('22023');
  });

  it('someone already in a household cannot accept another invitation', async () => {
    const code = await as(sub.owner, (tx) => createInvitation(tx, hh));
    expect((await dbError(as(sub.outsider, (tx) => acceptInvitation(tx, code)))).code).toBe(
      '23505',
    );
  });

  it('an invitation can never grant ownership, and app_user cannot edit invitations', async () => {
    const constraint = await dbError(
      db.execute(sql`insert into household_invitations
        (household_id, code_hash, role, created_by_membership_id, expires_at)
        select ${hh}::uuid, 'x', 'owner', id, now() + interval '1 day' from memberships
        where household_id = ${hh}::uuid limit 1`),
    );
    expect(constraint.message).toMatch(/household_invitations_adult_only/);

    const update = await dbError(
      as(sub.owner, (tx) => tx.execute(sql`update household_invitations set role = 'owner'`)),
    );
    expect(update.message).toMatch(/permission denied/);
    const insert = await dbError(
      as(sub.owner, (tx) =>
        tx.execute(sql`insert into household_invitations (household_id, code_hash, created_by_membership_id, expires_at)
          values (${hh}::uuid, 'y', ${mPartner}::uuid, now())`),
      ),
    );
    expect(insert.message).toMatch(/permission denied/);
  });

  it('only the owner can list invitations, and at most 5 can be open', async () => {
    expect(await as(sub.partner, (tx) => listOpenInvitations(tx, hh))).toEqual([]);
    const open = await as(sub.owner, (tx) => listOpenInvitations(tx, hh));
    for (let i = open.length; i < 5; i++) await as(sub.owner, (tx) => createInvitation(tx, hh));
    expect(await as(sub.owner, (tx) => listOpenInvitations(tx, hh))).toHaveLength(5);
    expect((await dbError(as(sub.owner, (tx) => createInvitation(tx, hh)))).code).toBe('54000');
  });

  it('removing a child is limited to the household’s adults and counts as a household change', async () => {
    const kid = await as(sub.partner, (tx) => addDependent(tx, hh, 'Kid R', '4-8'));
    const before = await as(sub.owner, (tx) => getHouseholdLastChange(tx, hh));
    expect((await dbError(as(sub.outsider, (tx) => removeDependent(tx, kid)))).code).toBe('42501');
    await new Promise((r) => setTimeout(r, 5));
    await as(sub.owner, (tx) => removeDependent(tx, kid));
    const after = await as(sub.owner, (tx) => getHouseholdLastChange(tx, hh));
    expect(after!.getTime()).toBeGreaterThan(before!.getTime());
  });

  it('only the owner removes adults; never themself, nor a child’s only guardian', async () => {
    const mOwner = (await as(sub.owner, (tx) => getCurrentUser(tx)))!.membership!.membershipId;
    const kid = await as(sub.partner, (tx) => addDependent(tx, hh, 'Kid G', '9-13'));

    expect((await dbError(as(sub.owner, (tx) => removeMember(tx, mPartner)))).code).toBe('23503');
    expect((await dbError(as(sub.partner, (tx) => removeMember(tx, mOwner)))).code).toBe('42501');
    expect((await dbError(as(sub.owner, (tx) => removeMember(tx, mOwner)))).code).toBe('22023');
    expect((await dbError(as(sub.outsider, (tx) => removeMember(tx, mPartner)))).code).toBe(
      '42501',
    );

    await as(sub.owner, (tx) => removeDependent(tx, kid));
    await as(sub.owner, (tx) => removeMember(tx, mPartner));
    expect((await as(sub.partner, (tx) => getCurrentUser(tx)))?.membership).toBeNull();
    const [event] = await t.owner`select actor_user_id from audit_events
      where action = 'membership.removed' and subject_id = ${mPartner}`;
    expect(event).toBeDefined();
  });
});
