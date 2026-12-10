'use server';
/**
 * Server actions for sign-in (local stand-in), household setup and safety screening.
 * Every action is an untrusted entry point: it re-checks identity and validates input;
 * RLS and the database functions enforce authorization again (defense in depth).
 */
import { randomInt, randomUUID } from 'node:crypto';
import {
  acceptInvitation,
  addDependent,
  createHousehold,
  createInvitation,
  ensureCurrentUser,
  getCurrentUser,
  getHouseholdSafetyView,
  recordConsent,
  recordScreening,
  removeDependent,
  removeMember,
  revokeInvitation,
  withUserTransaction,
  type AgeBandValue,
} from '@familylife/database';
import { AgeBand } from '@familylife/shared';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { localStubAllowed, readServerConfig } from './config';
import { getDb } from './db';
import { DEMO_NOTICE } from './household-eligibility';
import { DEMO_PEOPLE } from './local-session';
import type { InvitationState } from './invitation-state';
import { parseScreeningForm } from './screening-form';
import { endSession, getSessionIdentity, startLocalSession, type SessionIdentity } from './session';

async function requireIdentity(): Promise<SessionIdentity> {
  const identity = await getSessionIdentity();
  if (!identity) redirect('/sign-in');
  return identity;
}

/** Postgres error code from a Drizzle-wrapped error, if any. */
function pgCode(error: unknown): string | null {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return typeof cause?.code === 'string' ? cause.code : null;
}

export async function signInAsDemo(formData: FormData): Promise<void> {
  if (!localStubAllowed(readServerConfig())) redirect('/sign-in?error=disabled');
  const key = formData.get('person');
  const known = DEMO_PEOPLE.find((p) => p.key === key);
  const identity: SessionIdentity = known
    ? { sub: known.sub, name: known.name }
    : key === 'new'
      ? { sub: randomUUID(), name: `Demo person ${randomInt(1000, 10000)}` }
      : redirect('/sign-in?error=unknown');
  await startLocalSession(identity);
  await withUserTransaction(getDb(), { sub: identity.sub }, (tx) =>
    ensureCurrentUser(tx, identity.name, true),
  );
  redirect('/family');
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect('/');
}

const HouseholdForm = z.object({
  name: z.string().trim().min(1).max(80),
  acknowledge: z.literal('yes'),
});

export async function createHouseholdAction(formData: FormData): Promise<void> {
  const identity = await requireIdentity();
  const parsed = HouseholdForm.safeParse({
    name: formData.get('name'),
    acknowledge: formData.get('acknowledge'),
  });
  if (!parsed.success) redirect('/family?error=household_form');
  let error: string | null = null;
  try {
    await withUserTransaction(getDb(), { sub: identity.sub }, async (tx) => {
      await ensureCurrentUser(tx, identity.name, true);
      await createHousehold(tx, parsed.data.name, true);
      const me = await getCurrentUser(tx);
      if (!me?.membership) throw new Error('Household was not created');
      await recordConsent(tx, me.membership.membershipId, DEMO_NOTICE.kind, DEMO_NOTICE.version);
    });
  } catch (e) {
    error = pgCode(e) === '23505' ? 'already_in_household' : 'save_failed';
  }
  redirect(error ? `/family?error=${error}` : '/family');
}

export async function acknowledgeNoticeAction(formData: FormData): Promise<void> {
  const identity = await requireIdentity();
  if (formData.get('acknowledge') !== 'yes') redirect('/family?error=notice_required');
  await withUserTransaction(getDb(), { sub: identity.sub }, async (tx) => {
    const me = await getCurrentUser(tx);
    if (!me?.membership) return;
    await recordConsent(tx, me.membership.membershipId, DEMO_NOTICE.kind, DEMO_NOTICE.version);
  });
  redirect('/family');
}

const ChildForm = z.object({
  nickname: z.string().trim().min(1).max(40),
  ageBand: AgeBand,
});

export async function addChildAction(formData: FormData): Promise<void> {
  const identity = await requireIdentity();
  const parsed = ChildForm.safeParse({
    nickname: formData.get('nickname'),
    ageBand: formData.get('ageBand'),
  });
  if (!parsed.success) redirect('/family?error=child_form');
  let error: string | null = null;
  try {
    await withUserTransaction(getDb(), { sub: identity.sub }, async (tx) => {
      const me = await getCurrentUser(tx);
      if (!me?.membership) throw new Error('No household');
      await addDependent(
        tx,
        me.membership.householdId,
        parsed.data.nickname,
        parsed.data.ageBand as AgeBandValue,
      );
    });
  } catch {
    error = 'save_failed';
  }
  redirect(error ? `/family?error=${error}` : '/family');
}

export async function saveScreeningAction(formData: FormData): Promise<void> {
  const identity = await requireIdentity();
  const subjectParam = formData.get('subject');
  const subject = z.union([z.literal('me'), z.uuid()]).safeParse(subjectParam);
  if (!subject.success) redirect('/family?error=save_failed');
  const back = `/family/screening/${subject.data}`;

  const parsed = parseScreeningForm(formData);
  if (!parsed.ok) redirect(`${back}?error=${parsed.error}`);

  let error: string | null = null;
  try {
    await withUserTransaction(getDb(), { sub: identity.sub }, async (tx) => {
      const me = await getCurrentUser(tx);
      if (!me?.membership) throw new Error('No household');
      const { householdId, membershipId } = me.membership;
      let target:
        { kind: 'adult'; membershipId: string } | { kind: 'dependent'; dependentId: string };
      if (subject.data === 'me') {
        target = { kind: 'adult', membershipId };
      } else {
        // The dependent must belong to this household and be guarded by the caller.
        const diners = await getHouseholdSafetyView(tx, householdId);
        const child = diners.find(
          (d) => d.subjectKind === 'dependent' && d.subjectId === subject.data,
        );
        if (!child || !child.guardianIds.includes(membershipId)) throw new Error('Not a guardian');
        target = { kind: 'dependent', dependentId: child.subjectId };
      }
      await recordScreening(tx, {
        householdId,
        subject: target,
        confirmedByMembershipId: membershipId,
        ...parsed.value,
      });
    });
  } catch {
    error = 'save_failed';
  }
  redirect(error ? `${back}?error=${error}` : '/family?saved=1');
}

/** Owner only (checked again in the database). Returns the code to show once. */
export async function createInvitationAction(
  _prev: InvitationState,
  _formData: FormData,
): Promise<InvitationState> {
  const identity = await requireIdentity();
  try {
    const code = await withUserTransaction(getDb(), { sub: identity.sub }, async (tx) => {
      const me = await getCurrentUser(tx);
      if (!me?.membership) throw new Error('No household');
      return createInvitation(tx, me.membership.householdId);
    });
    return { code, error: null };
  } catch (e) {
    return {
      code: null,
      error:
        pgCode(e) === '54000'
          ? 'You already have 5 open invitations. Cancel one first.'
          : 'The invitation could not be created.',
    };
  }
}

export async function acceptInvitationAction(formData: FormData): Promise<void> {
  const identity = await requireIdentity();
  const code = z.string().max(64).safeParse(formData.get('code'));
  if (!code.success) redirect('/family?error=invitation_invalid');
  let error: string | null = null;
  try {
    await withUserTransaction(getDb(), { sub: identity.sub }, async (tx) => {
      await ensureCurrentUser(tx, identity.name, true);
      await acceptInvitation(tx, code.data);
    });
  } catch (e) {
    error = pgCode(e) === '23505' ? 'already_in_household' : 'invitation_invalid';
  }
  redirect(error ? `/family?error=${error}` : '/family');
}

export async function revokeInvitationAction(formData: FormData): Promise<void> {
  const identity = await requireIdentity();
  const id = z.uuid().safeParse(formData.get('invitationId'));
  if (!id.success) redirect('/family?error=save_failed');
  let error: string | null = null;
  try {
    await withUserTransaction(getDb(), { sub: identity.sub }, (tx) =>
      revokeInvitation(tx, id.data),
    );
  } catch {
    error = 'save_failed';
  }
  redirect(error ? `/family?error=${error}` : '/family');
}

export async function removeChildAction(formData: FormData): Promise<void> {
  const identity = await requireIdentity();
  const id = z.uuid().safeParse(formData.get('dependentId'));
  if (!id.success) redirect('/family?error=save_failed');
  let error: string | null = null;
  try {
    await withUserTransaction(getDb(), { sub: identity.sub }, (tx) => removeDependent(tx, id.data));
  } catch {
    error = 'save_failed';
  }
  redirect(error ? `/family?error=${error}` : '/family');
}

export async function removeMemberAction(formData: FormData): Promise<void> {
  const identity = await requireIdentity();
  const id = z.uuid().safeParse(formData.get('membershipId'));
  if (!id.success) redirect('/family?error=save_failed');
  let error: string | null = null;
  try {
    await withUserTransaction(getDb(), { sub: identity.sub }, (tx) => removeMember(tx, id.data));
  } catch (e) {
    error = pgCode(e) === '23503' ? 'sole_guardian' : 'save_failed';
  }
  redirect(error ? `/family?error=${error}` : '/family');
}
