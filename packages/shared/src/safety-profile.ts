import { z } from 'zod';

/** Branded identifiers. Values are opaque strings; the brand prevents mixing ID kinds. */
export const HouseholdId = z.string().min(1).brand<'HouseholdId'>();
export type HouseholdId = z.infer<typeof HouseholdId>;
export const MemberId = z.string().min(1).brand<'MemberId'>();
export type MemberId = z.infer<typeof MemberId>;
export const ProfileVersionId = z.string().min(1).brand<'ProfileVersionId'>();
export type ProfileVersionId = z.infer<typeof ProfileVersionId>;
export const AllergenId = z.string().min(1).brand<'AllergenId'>();
export type AllergenId = z.infer<typeof AllergenId>;
export const PolicyVersion = z.string().min(1).brand<'PolicyVersion'>();
export type PolicyVersion = z.infer<typeof PolicyVersion>;

/** ISO-8601 instant passed in by callers. Engines never read a clock. */
export const Instant = z.iso.datetime({ offset: true });
export type Instant = z.infer<typeof Instant>;

/** Allergy status has no default: absence of a screening row means UNKNOWN. */
export const AllergyStatus = z.enum(['UNKNOWN', 'NONE_REPORTED', 'KNOWN', 'SUSPECTED']);
export type AllergyStatus = z.infer<typeof AllergyStatus>;

export const MedicalRestrictionKind = z.enum(['INTOLERANCE', 'CELIAC', 'OTHER_MEDICAL']);
export type MedicalRestrictionKind = z.infer<typeof MedicalRestrictionKind>;

/** Age bands for dependents. Which bands are supported is policy (AS-19), not hard-coded here. */
export const AgeBand = z.enum(['0-1', '1-3', '4-8', '9-13', '14-17']);
export type AgeBand = z.infer<typeof AgeBand>;

/**
 * A preference exclusion (for example vegetarian, "no mushrooms"). It is checked through the
 * ingredient graph against reviewed canonical ingredient IDs and categories only; an exclusion
 * with neither cannot be checked and blocks (EXC_UNRESOLVED). Free text is never matched.
 */
export const IngredientExclusion = z.object({
  label: z.string().min(1),
  canonicalIds: z.array(z.string().min(1)).default([]),
  categories: z.array(z.string().min(1)).default([]),
});
export type IngredientExclusion = z.infer<typeof IngredientExclusion>;

const Screening = z.object({
  completed: z.boolean(),
  confirmedBy: MemberId,
  confirmedAt: Instant,
  conflicting: z.boolean(),
});

const DinerBase = {
  memberId: MemberId,
  householdId: HouseholdId,
  profileVersion: ProfileVersionId,
  /** null when no screening exists yet. */
  screening: Screening.nullable(),
  allergyStatus: AllergyStatus,
  allergenIds: z.array(AllergenId),
  customAllergens: z.array(z.string()),
  /** Declarations such as "nut allergy" stay unresolved; never mapped to specific allergens automatically. */
  ambiguousDeclarations: z.array(z.string()),
  /** Category only; no diagnosis text is stored here. */
  medicalRestrictions: z.array(MedicalRestrictionKind),
  exclusions: z.array(IngredientExclusion),
};

export const AdultDiner = z.object({ ...DinerBase, kind: z.literal('adult') });
export const DependentDiner = z.object({
  ...DinerBase,
  kind: z.literal('dependent'),
  ageBand: AgeBand,
  /** Adult members holding the guardian capability for this dependent. */
  guardianIds: z.array(MemberId).min(1),
});
export const DinerSafetyProfile = z.discriminatedUnion('kind', [AdultDiner, DependentDiner]);
export type DinerSafetyProfile = z.infer<typeof DinerSafetyProfile>;

export const TriState = z.enum(['yes', 'no', 'unanswered']);
export type TriState = z.infer<typeof TriState>;

/** Present only for a consenting adult using energy targets. Unanswered counts as excluded (R-ELG-001). */
export const AdultEnergyProfile = z.object({
  memberId: MemberId,
  deficitRequested: z.boolean(),
  weightManagementConsent: z.enum(['given', 'withdrawn', 'paused', 'missing']),
  exclusionScreening: z.object({
    pregnancy: TriState,
    breastfeeding: TriState,
    eatingDisorderRisk: TriState,
    underweight: TriState,
    clinicalNutritionCondition: TriState,
    confirmedAt: Instant,
  }),
});
export type AdultEnergyProfile = z.infer<typeof AdultEnergyProfile>;
