/**
 * Household, dependent, screening and consent data access (Milestone 1).
 * Every function takes a UserTransaction from withUserTransaction, so identity comes from the
 * server-verified claims and RLS applies. Creation of users, households and dependents goes
 * through the SECURITY DEFINER functions in drizzle/0002_household_functions.sql.
 *
 * Arrays are passed as JSON and expanded in SQL; drizzle would otherwise spread a JS array
 * into separate parameters.
 */
import { sql } from 'drizzle-orm';
import type { UserTransaction } from './client';

export type MembershipRole = 'owner' | 'adult' | 'helper';
export type AllergyStatusValue = 'UNKNOWN' | 'NONE_REPORTED' | 'KNOWN' | 'SUSPECTED';
export type MedicalRestrictionValue = 'INTOLERANCE' | 'CELIAC' | 'OTHER_MEDICAL';
export type AgeBandValue = '0-1' | '1-3' | '4-8' | '9-13' | '14-17';

export interface CurrentUser {
  userId: string;
  displayName: string;
  membership: {
    membershipId: string;
    householdId: string;
    householdName: string;
    role: MembershipRole;
  } | null;
}

export interface DinerSafetyRow {
  subjectKind: 'adult' | 'dependent';
  subjectId: string;
  displayName: string;
  ageBand: AgeBandValue | null;
  guardianIds: string[];
  screening: {
    id: string;
    completed: boolean;
    conflicting: boolean;
    allergyStatus: AllergyStatusValue;
    allergenIds: string[];
    customAllergens: string[];
    ambiguousDeclarations: string[];
    hasMedicalRestriction: boolean;
    confirmedBy: string;
    confirmedAt: Date;
  } | null;
}

export type ScreeningSubject =
  { kind: 'adult'; membershipId: string } | { kind: 'dependent'; dependentId: string };

export interface ScreeningInput {
  householdId: string;
  subject: ScreeningSubject;
  confirmedByMembershipId: string;
  completed: boolean;
  conflicting: boolean;
  allergyStatus: AllergyStatusValue;
  allergenIds: readonly string[];
  customAllergens: readonly string[];
  ambiguousDeclarations: readonly string[];
  medicalRestrictions: readonly MedicalRestrictionValue[];
}

export interface ScreeningDetail {
  id: string;
  version: number;
  completed: boolean;
  conflicting: boolean;
  allergyStatus: AllergyStatusValue;
  allergenIds: string[];
  customAllergens: string[];
  ambiguousDeclarations: string[];
  medicalRestrictions: MedicalRestrictionValue[];
  confirmedBy: string;
  confirmedAt: Date;
}

type Row = Record<string, unknown>;
const rowsOf = (result: unknown): Row[] => result as Row[];
const jsonArray = (values: readonly string[]) => JSON.stringify([...new Set(values)].sort());

/** Creates the users row for the signed-in subject if needed; returns users.id. */
export async function ensureCurrentUser(
  tx: UserTransaction,
  displayName: string,
  synthetic: boolean,
): Promise<string> {
  const rows = rowsOf(
    await tx.execute(sql`select app.ensure_current_user(${displayName}, ${synthetic}) as id`),
  );
  return String(rows[0]?.['id']);
}

/** The signed-in user and their household membership, or null if no users row exists. */
export async function getCurrentUser(tx: UserTransaction): Promise<CurrentUser | null> {
  const rows = rowsOf(
    await tx.execute(sql`
      select u.id as user_id, u.display_name, m.id as membership_id, m.household_id,
             m.role::text as role, h.name as household_name
        from users u
        left join memberships m on m.user_id = u.id
        left join households h on h.id = m.household_id
       where u.id = app.current_user_id()
       order by m.created_at
       limit 1`),
  );
  const row = rows[0];
  if (!row) return null;
  return {
    userId: String(row['user_id']),
    displayName: String(row['display_name']),
    membership:
      row['membership_id'] == null
        ? null
        : {
            membershipId: String(row['membership_id']),
            householdId: String(row['household_id']),
            householdName: String(row['household_name']),
            role: row['role'] as MembershipRole,
          },
  };
}

export async function createHousehold(
  tx: UserTransaction,
  name: string,
  synthetic: boolean,
): Promise<string> {
  const rows = rowsOf(
    await tx.execute(sql`select app.create_household(${name}, ${synthetic}) as id`),
  );
  return String(rows[0]?.['id']);
}

export async function addDependent(
  tx: UserTransaction,
  householdId: string,
  nickname: string,
  ageBand: AgeBandValue,
): Promise<string> {
  const rows = rowsOf(
    await tx.execute(
      sql`select app.add_dependent(${householdId}::uuid, ${nickname}, ${ageBand}::age_band) as id`,
    ),
  );
  return String(rows[0]?.['id']);
}

/** Latest screening of every intended diner (adults and dependents); empty for non-members. */
export async function getHouseholdSafetyView(
  tx: UserTransaction,
  householdId: string,
): Promise<DinerSafetyRow[]> {
  const rows = rowsOf(
    await tx.execute(sql`
      select subject_kind, subject_id, display_name, age_band::text as age_band, guardian_ids,
             screening_id, completed, conflicting, allergy_status::text as allergy_status,
             allergen_ids, custom_allergens, ambiguous_declarations, has_medical_restriction,
             confirmed_by, confirmed_at
        from app.household_safety_view(${householdId}::uuid)`),
  );
  return rows.map((r) => ({
    subjectKind: r['subject_kind'] as 'adult' | 'dependent',
    subjectId: String(r['subject_id']),
    displayName: String(r['display_name']),
    ageBand: (r['age_band'] as AgeBandValue | null) ?? null,
    guardianIds: ((r['guardian_ids'] as string[] | null) ?? []).map(String),
    screening:
      r['screening_id'] == null
        ? null
        : {
            id: String(r['screening_id']),
            completed: Boolean(r['completed']),
            conflicting: Boolean(r['conflicting']),
            allergyStatus: r['allergy_status'] as AllergyStatusValue,
            allergenIds: (r['allergen_ids'] as string[]) ?? [],
            customAllergens: (r['custom_allergens'] as string[]) ?? [],
            ambiguousDeclarations: (r['ambiguous_declarations'] as string[]) ?? [],
            hasMedicalRestriction: Boolean(r['has_medical_restriction']),
            confirmedBy: String(r['confirmed_by']),
            confirmedAt: new Date(r['confirmed_at'] as string | Date),
          },
  }));
}

/** Latest change to the diner set or to any restriction, or null if none is recorded. */
export async function getHouseholdLastChange(
  tx: UserTransaction,
  householdId: string,
): Promise<Date | null> {
  const rows = rowsOf(
    await tx.execute(sql`select app.household_last_change(${householdId}::uuid) as at`),
  );
  const at = rows[0]?.['at'];
  return at == null ? null : new Date(at as string | Date);
}

/** Latest screening for a subject the caller may see (self, or a dependent they guard). */
export async function getScreeningDetail(
  tx: UserTransaction,
  subject: ScreeningSubject,
): Promise<ScreeningDetail | null> {
  const where =
    subject.kind === 'adult'
      ? sql`membership_id = ${subject.membershipId}::uuid`
      : sql`dependent_id = ${subject.dependentId}::uuid`;
  const rows = rowsOf(
    await tx.execute(sql`
      select id, version, completed, conflicting, allergy_status::text as allergy_status,
             allergen_ids, custom_allergens, ambiguous_declarations,
             medical_restrictions::text[] as medical_restrictions,
             confirmed_by_membership_id, confirmed_at
        from safety_screenings where ${where}
       order by version desc limit 1`),
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: String(r['id']),
    version: Number(r['version']),
    completed: Boolean(r['completed']),
    conflicting: Boolean(r['conflicting']),
    allergyStatus: r['allergy_status'] as AllergyStatusValue,
    allergenIds: (r['allergen_ids'] as string[]) ?? [],
    customAllergens: (r['custom_allergens'] as string[]) ?? [],
    ambiguousDeclarations: (r['ambiguous_declarations'] as string[]) ?? [],
    medicalRestrictions: (r['medical_restrictions'] as MedicalRestrictionValue[]) ?? [],
    confirmedBy: String(r['confirmed_by_membership_id']),
    confirmedAt: new Date(r['confirmed_at'] as string | Date),
  };
}

/**
 * Records a new immutable screening version and an audit event (no health values in the event).
 * RLS decides who may record it: the adult themself, or a guardian of the dependent.
 */
export async function recordScreening(
  tx: UserTransaction,
  input: ScreeningInput,
): Promise<{ id: string; version: number }> {
  const subjectColumns =
    input.subject.kind === 'adult'
      ? { membershipId: input.subject.membershipId, dependentId: null }
      : { membershipId: null, dependentId: input.subject.dependentId };
  const versionWhere =
    input.subject.kind === 'adult'
      ? sql`membership_id = ${input.subject.membershipId}::uuid`
      : sql`dependent_id = ${input.subject.dependentId}::uuid`;
  const rows = rowsOf(
    await tx.execute(sql`
      insert into safety_screenings
        (household_id, membership_id, dependent_id, version, completed, conflicting,
         allergy_status, allergen_ids, custom_allergens, ambiguous_declarations,
         medical_restrictions, confirmed_by_membership_id, confirmed_at)
      values (
        ${input.householdId}::uuid,
        ${subjectColumns.membershipId}::uuid,
        ${subjectColumns.dependentId}::uuid,
        (select coalesce(max(version), 0) + 1 from safety_screenings where ${versionWhere}),
        ${input.completed}, ${input.conflicting}, ${input.allergyStatus}::allergy_status,
        array(select jsonb_array_elements_text(${jsonArray(input.allergenIds)}::jsonb)),
        array(select jsonb_array_elements_text(${jsonArray(input.customAllergens)}::jsonb)),
        array(select jsonb_array_elements_text(${jsonArray(input.ambiguousDeclarations)}::jsonb)),
        array(select jsonb_array_elements_text(${jsonArray(input.medicalRestrictions)}::jsonb)
                ::medical_restriction_kind),
        ${input.confirmedByMembershipId}::uuid, now())
      returning id, version`),
  );
  const row = rows[0];
  if (!row) throw new Error('Screening was not recorded');
  const id = String(row['id']);
  const version = Number(row['version']);
  await tx.execute(sql`
    insert into audit_events (household_id, actor_user_id, action, subject_table, subject_id, details)
    values (${input.householdId}::uuid, app.current_user_id(), 'screening.recorded',
            'safety_screenings', ${id}::uuid, ${JSON.stringify({ version })}::jsonb)`);
  return { id, version };
}

export async function recordConsent(
  tx: UserTransaction,
  membershipId: string,
  kind: string,
  noticeVersion: string,
): Promise<void> {
  await tx.execute(sql`
    insert into consents (membership_id, kind, notice_version, given_at)
    values (${membershipId}::uuid, ${kind}, ${noticeVersion}, now())`);
}

export async function hasCurrentConsent(
  tx: UserTransaction,
  membershipId: string,
  kind: string,
  noticeVersion: string,
): Promise<boolean> {
  const rows = rowsOf(
    await tx.execute(sql`
      select 1 from consents
       where membership_id = ${membershipId}::uuid and kind = ${kind}
         and notice_version = ${noticeVersion} and withdrawn_at is null
       limit 1`),
  );
  return rows.length > 0;
}

export interface OpenInvitation {
  id: string;
  createdAt: Date;
  expiresAt: Date;
}

/** Owner only. Returns the 20-character code; it is shown once and never stored in clear. */
export async function createInvitation(tx: UserTransaction, householdId: string): Promise<string> {
  const rows = rowsOf(
    await tx.execute(sql`select app.create_invitation(${householdId}::uuid) as code`),
  );
  return String(rows[0]?.['code']);
}

/** Joins the household of a valid invitation; returns its household ID. */
export async function acceptInvitation(tx: UserTransaction, code: string): Promise<string> {
  const rows = rowsOf(await tx.execute(sql`select app.accept_invitation(${code}) as id`));
  return String(rows[0]?.['id']);
}

export async function revokeInvitation(tx: UserTransaction, invitationId: string): Promise<void> {
  await tx.execute(sql`select app.revoke_invitation(${invitationId}::uuid)`);
}

/** Open (not accepted, revoked or expired) invitations; visible to the owner only (RLS). */
export async function listOpenInvitations(
  tx: UserTransaction,
  householdId: string,
): Promise<OpenInvitation[]> {
  const rows = rowsOf(
    await tx.execute(sql`
      select id, created_at, expires_at from household_invitations
       where household_id = ${householdId}::uuid and accepted_at is null
         and revoked_at is null and expires_at > now()
       order by created_at`),
  );
  return rows.map((r) => ({
    id: String(r['id']),
    createdAt: new Date(r['created_at'] as string | Date),
    expiresAt: new Date(r['expires_at'] as string | Date),
  }));
}

export async function removeDependent(tx: UserTransaction, dependentId: string): Promise<void> {
  await tx.execute(sql`select app.remove_dependent(${dependentId}::uuid)`);
}

export async function removeMember(tx: UserTransaction, membershipId: string): Promise<void> {
  await tx.execute(sql`select app.remove_member(${membershipId}::uuid)`);
}
