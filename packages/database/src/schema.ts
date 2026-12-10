/**
 * Milestone 1 schema: identity, households, profiles, consents, safety screening, audit.
 * Roles, grants and RLS policies live in the hand-written migration
 * drizzle/0001_roles_and_rls.sql (ADR-0003).
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const membershipRole = pgEnum('membership_role', ['owner', 'adult', 'helper']);
export const allergyStatus = pgEnum('allergy_status', [
  'UNKNOWN',
  'NONE_REPORTED',
  'KNOWN',
  'SUSPECTED',
]);
export const medicalRestrictionKind = pgEnum('medical_restriction_kind', [
  'INTOLERANCE',
  'CELIAC',
  'OTHER_MEDICAL',
]);
export const ageBand = pgEnum('age_band', ['0-1', '1-3', '4-8', '9-13', '14-17']);
export const triState = pgEnum('tri_state', ['yes', 'no', 'unanswered']);

/** Mirrors the Supabase Auth user; `auth_user_id` is the JWT `sub`. */
export const users = pgTable('users', {
  id: id(),
  authUserId: uuid('auth_user_id').notNull().unique(),
  displayName: text('display_name').notNull(),
  isSynthetic: boolean('is_synthetic').notNull().default(false),
  createdAt: createdAt(),
});

export const households = pgTable('households', {
  id: id(),
  name: text('name').notNull(),
  isSynthetic: boolean('is_synthetic').notNull().default(false),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: membershipRole('role').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('memberships_household_user').on(t.householdId, t.userId)],
);

/**
 * Invitations to join a household as an adult (M1-16). Only a SHA-256 hash of the code is
 * stored. Single use, expiring, revocable; the role is fixed to 'adult' so a code can never
 * grant ownership. Created and accepted only through SECURITY DEFINER functions (0003).
 */
export const householdInvitations = pgTable(
  'household_invitations',
  {
    id: id(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull().unique(),
    role: membershipRole('role').notNull().default('adult'),
    createdByMembershipId: uuid('created_by_membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    check('household_invitations_adult_only', sql`${t.role} = 'adult'`),
    index('household_invitations_household').on(t.householdId),
  ],
);

/** Dependents have no login: nickname, age band and preferences only (AS-07). */
export const dependents = pgTable('dependents', {
  id: id(),
  householdId: uuid('household_id')
    .notNull()
    .references(() => households.id, { onDelete: 'cascade' }),
  nickname: text('nickname').notNull(),
  ageBand: ageBand('age_band').notNull(),
  createdAt: createdAt(),
});

export const dependentGuardians = pgTable(
  'dependent_guardians',
  {
    dependentId: uuid('dependent_id')
      .notNull()
      .references(() => dependents.id, { onDelete: 'cascade' }),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.dependentId, t.membershipId] })],
);

export const memberPreferences = pgTable(
  'member_preferences',
  {
    id: id(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    membershipId: uuid('membership_id').references(() => memberships.id, { onDelete: 'cascade' }),
    dependentId: uuid('dependent_id').references(() => dependents.id, { onDelete: 'cascade' }),
    exclusions: jsonb('exclusions').$type<{ label: string }[]>().notNull().default([]),
    likes: jsonb('likes').$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'member_preferences_one_subject',
      sql`(${t.membershipId} is null) <> (${t.dependentId} is null)`,
    ),
  ],
);

/**
 * Safety screening, one immutable row per version. A diner with no row reads as UNKNOWN.
 * Allergy, ambiguous declarations, custom allergens and medical restrictions are stored separately.
 */
export const safetyScreenings = pgTable(
  'safety_screenings',
  {
    id: id(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    membershipId: uuid('membership_id').references(() => memberships.id, { onDelete: 'cascade' }),
    dependentId: uuid('dependent_id').references(() => dependents.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    completed: boolean('completed').notNull(),
    conflicting: boolean('conflicting').notNull(),
    allergyStatus: allergyStatus('allergy_status').notNull(),
    allergenIds: text('allergen_ids')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    customAllergens: text('custom_allergens')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    ambiguousDeclarations: text('ambiguous_declarations')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    medicalRestrictions: medicalRestrictionKind('medical_restrictions')
      .array()
      .notNull()
      .default(sql`'{}'::medical_restriction_kind[]`),
    confirmedByMembershipId: uuid('confirmed_by_membership_id')
      .notNull()
      .references(() => memberships.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'safety_screenings_one_subject',
      sql`(${t.membershipId} is null) <> (${t.dependentId} is null)`,
    ),
    uniqueIndex('safety_screenings_member_version').on(t.membershipId, t.version),
    uniqueIndex('safety_screenings_dependent_version').on(t.dependentId, t.version),
  ],
);

/** Private adult health profile, owner-only (M1-22). Values are optional; nothing is inferred. */
export const healthProfiles = pgTable(
  'health_profiles',
  {
    id: id(),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    heightCm: integer('height_cm'),
    ageYears: integer('age_years'),
    /** "Sex used for energy estimate" — separate from gender identity (SPEC_REVIEW B6). */
    energyEquationSex: text('energy_equation_sex'),
    activityLevel: text('activity_level'),
    pregnancy: triState('pregnancy').notNull().default('unanswered'),
    breastfeeding: triState('breastfeeding').notNull().default('unanswered'),
    eatingDisorderRisk: triState('eating_disorder_risk').notNull().default('unanswered'),
    underweight: triState('underweight').notNull().default('unanswered'),
    clinicalNutritionCondition: triState('clinical_nutrition_condition')
      .notNull()
      .default('unanswered'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('health_profiles_member_version').on(t.membershipId, t.version),
    check(
      'health_profiles_energy_sex',
      sql`${t.energyEquationSex} is null or ${t.energyEquationSex} in ('male_equation','female_equation')`,
    ),
  ],
);

export const consents = pgTable(
  'consents',
  {
    id: id(),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    noticeVersion: text('notice_version').notNull(),
    givenAt: timestamp('given_at', { withTimezone: true }).notNull(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  },
  (t) => [index('consents_member_kind').on(t.membershipId, t.kind)],
);

/** Append-only (M1-19): runtime roles get INSERT and SELECT only. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: id(),
    householdId: uuid('household_id'),
    actorUserId: uuid('actor_user_id'),
    action: text('action').notNull(),
    subjectTable: text('subject_table'),
    subjectId: uuid('subject_id'),
    /** Never raw health values; references and change kinds only. */
    details: jsonb('details').notNull().default({}),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_events_household').on(t.householdId, t.occurredAt)],
);
