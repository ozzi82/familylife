/**
 * Milestone 2 schema: allergen ontology, ingredient catalogue, evidence, rule registry, kill
 * switches, validation records and published recommendation versions (SAFETY_ENGINE.md, ADR-0003).
 * Grants, row-level security, immutability triggers, invalidation triggers and seeds are in the
 * hand-written part of drizzle/0004_safety_catalog_and_publication.sql.
 * Safety-critical: needs independent review (AS-24).
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { ageBand, households, users } from './schema';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const reviewStatus = pgEnum('review_status', ['draft', 'in_review', 'approved', 'revoked']);
export const evidenceState = pgEnum('evidence_state', [
  'PRESENT',
  'NO_KNOWN_PRESENCE',
  'POSSIBLE_CROSS_CONTACT',
  'UNKNOWN',
  'CONFLICTING',
]);
export const evidenceBasis = pgEnum('evidence_basis', [
  'INHERENT',
  'PRODUCT_FORMULATION',
  'CROSS_CONTACT',
]);
export const validationOutcome = pgEnum('validation_outcome', ['PASS', 'BLOCK', 'REVIEW_REQUIRED']);
export const ruleStatus = pgEnum('rule_status', ['draft', 'in_review', 'approved', 'retired']);
export const recommendationStatus = pgEnum('recommendation_status', [
  'current',
  'superseded',
  'invalidated',
]);

// ---- allergen ontology (M2-06) -----------------------------------------------------------------

export const allergens = pgTable(
  'allergens',
  {
    id: text('id').primaryKey(),
    label: text('label').notNull(),
    category: text('category').notNull(),
    reviewStatus: reviewStatus('review_status').notNull().default('draft'),
    createdAt: createdAt(),
  },
  (t) => [check('allergens_category', sql`${t.category} in ('us_major', 'specific')`)],
);

/** Reviewed alias text (lower case, single spaces) to an allergen. */
export const allergenAliases = pgTable(
  'allergen_aliases',
  {
    alias: text('alias').primaryKey(),
    allergenId: text('allergen_id')
      .notNull()
      .references(() => allergens.id),
    reviewStatus: reviewStatus('review_status').notNull().default('draft'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check('allergen_aliases_normalized', sql`${t.alias} = lower(btrim(${t.alias}))`),
    check(
      'allergen_aliases_independent_review',
      sql`${t.reviewedByUserId} is null or ${t.reviewedByUserId} <> ${t.createdByUserId}`,
    ),
  ],
);

/** Reviewed "member of" rows only (almond → tree_nuts). Peanut has no relationship to tree nuts. */
export const allergenRelationships = pgTable(
  'allergen_relationships',
  {
    childId: text('child_id')
      .notNull()
      .references(() => allergens.id),
    parentId: text('parent_id')
      .notNull()
      .references(() => allergens.id),
    relation: text('relation').notNull().default('member_of'),
    reviewStatus: reviewStatus('review_status').notNull().default('draft'),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'allergen_relationships_independent_review',
      sql`${t.reviewedByUserId} is null or ${t.reviewedByUserId} <> ${t.createdByUserId}`,
    ),
    primaryKey({ columns: [t.childId, t.parentId] }),
    check('allergen_relationships_kind', sql`${t.relation} = 'member_of'`),
    check('allergen_relationships_not_self', sql`${t.childId} <> ${t.parentId}`),
  ],
);

// ---- ingredient catalogue (M2-07, M2-08) -----------------------------------------------------

export const ingredients = pgTable('ingredients', {
  /** Canonical ID shared by all versions, for example "ing:walnut". */
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  createdAt: createdAt(),
});

/** Reserved, empty (AS-16). Any reference evaluates to UNKNOWN and blocks (ALG_FORMULATION_STALE). */
export const productFormulations = pgTable('product_formulations', {
  id: id(),
  ingredientId: text('ingredient_id')
    .notNull()
    .references(() => ingredients.id),
  manufacturer: text('manufacturer').notNull(),
  productName: text('product_name').notNull(),
  capturedAt: timestamp('captured_at', { withTimezone: true }).notNull(),
  stale: boolean('stale').notNull().default(true),
  createdAt: createdAt(),
});

/** Immutable once out of draft: an edit is a new version (trigger in 0004). */
export const ingredientVersions = pgTable(
  'ingredient_versions',
  {
    id: id(),
    ingredientId: text('ingredient_id')
      .notNull()
      .references(() => ingredients.id),
    version: integer('version').notNull(),
    kind: text('kind').notNull(),
    /** False for generic compounds (pesto, dressing, granola) whose composition is not reviewed. */
    compositionKnown: boolean('composition_known').notNull(),
    categories: text('categories')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    formulationId: uuid('formulation_id').references(() => productFormulations.id),
    reviewStatus: reviewStatus('review_status').notNull().default('draft'),
    /** Where the definition came from (reviewed reference, internal fixture). Never an AI output. */
    source: text('source').notNull(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique('ingredient_versions_ingredient_version').on(t.ingredientId, t.version),
    check('ingredient_versions_kind', sql`${t.kind} in ('leaf', 'compound')`),
    check('ingredient_versions_version_positive', sql`${t.version} > 0`),
    check(
      'ingredient_versions_independent_review',
      sql`${t.reviewedByUserId} is null or ${t.reviewedByUserId} <> ${t.createdByUserId}`,
    ),
  ],
);

export const ingredientComponents = pgTable(
  'ingredient_components',
  {
    parentVersionId: uuid('parent_version_id')
      .notNull()
      .references(() => ingredientVersions.id),
    componentVersionId: uuid('component_version_id')
      .notNull()
      .references(() => ingredientVersions.id),
    quantityGrams: numeric('quantity_grams', { precision: 12, scale: 3 }),
    optional: boolean('optional').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.parentVersionId, t.componentVersionId] }),
    check('ingredient_components_not_self', sql`${t.parentVersionId} <> ${t.componentVersionId}`),
    check(
      'ingredient_components_quantity',
      sql`${t.quantityGrams} is null or ${t.quantityGrams} > 0`,
    ),
  ],
);

export const ingredientAllergenEvidence = pgTable(
  'ingredient_allergen_evidence',
  {
    id: id(),
    version: integer('version').notNull().default(1),
    ingredientVersionId: uuid('ingredient_version_id')
      .notNull()
      .references(() => ingredientVersions.id),
    allergenId: text('allergen_id')
      .notNull()
      .references(() => allergens.id),
    basis: evidenceBasis('basis').notNull(),
    state: evidenceState('state').notNull(),
    reviewStatus: reviewStatus('review_status').notNull().default('draft'),
    stale: boolean('stale').notNull().default(false),
    source: text('source').notNull(),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique('ingredient_allergen_evidence_key').on(
      t.ingredientVersionId,
      t.allergenId,
      t.basis,
      t.version,
    ),
    check(
      'ingredient_allergen_evidence_independent_review',
      sql`${t.reviewedByUserId} is null or ${t.reviewedByUserId} <> ${t.createdByUserId}`,
    ),
    index('ingredient_allergen_evidence_version').on(t.ingredientVersionId),
  ],
);

/** Reserved, empty (AS-16). Missing evidence evaluates to UNKNOWN (ALG_CROSS_CONTACT_EVIDENCE_MISSING). */
export const crossContactEvidence = pgTable('cross_contact_evidence', {
  id: id(),
  ingredientVersionId: uuid('ingredient_version_id')
    .notNull()
    .references(() => ingredientVersions.id),
  allergenId: text('allergen_id')
    .notNull()
    .references(() => allergens.id),
  state: evidenceState('state').notNull(),
  source: text('source').notNull(),
  capturedAt: timestamp('captured_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

// ---- rule registry (M2-13) ---------------------------------------------------------------------

export const scientificSources = pgTable('scientific_sources', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  sourceVersion: text('source_version'),
  accessedOn: date('accessed_on'),
  /** Null until a person has checked the primary source. Never filled in automatically. */
  verifiedBy: text('verified_by'),
  createdAt: createdAt(),
});

export const nutritionRules = pgTable(
  'nutrition_rules',
  {
    ruleId: text('rule_id').notNull(),
    version: text('version').notNull(),
    status: ruleStatus('status').notNull().default('draft'),
    isCurrent: boolean('is_current').notNull().default(false),
    sourceId: text('source_id').references(() => scientificSources.id),
    population: text('population'),
    units: text('units'),
    rationale: text('rationale'),
    reviewer: text('reviewer'),
    effectiveDate: date('effective_date'),
    value: jsonb('value'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ruleId, t.version] }),
    uniqueIndex('nutrition_rules_one_current')
      .on(t.ruleId)
      .where(sql`${t.isCurrent}`),
  ],
);

export const safetyPolicyVersions = pgTable(
  'safety_policy_versions',
  {
    version: text('version').primaryKey(),
    isCurrent: boolean('is_current').notNull().default(false),
    approved: boolean('approved').notNull().default(false),
    /** Engineering parameters (AS-26): resolver limits and the offline window. */
    graphMaxDepth: integer('graph_max_depth').notNull(),
    graphMaxNodes: integer('graph_max_nodes').notNull(),
    supportedAgeBands: ageBand('supported_age_bands')
      .array()
      .notNull()
      .default(sql`'{}'::age_band[]`),
    reconfirmationIntervalDays: integer('reconfirmation_interval_days'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('safety_policy_versions_one_current')
      .on(t.isCurrent)
      .where(sql`${t.isCurrent}`),
    check(
      'safety_policy_versions_limits',
      sql`${t.graphMaxDepth} between 1 and 64 and ${t.graphMaxNodes} between 1 and 100000`,
    ),
  ],
);

// ---- kill switches (M2-20) ---------------------------------------------------------------------

export const killSwitches = pgTable(
  'kill_switches',
  {
    id: id(),
    switchId: text('switch_id').notNull(),
    householdId: uuid('household_id').references(() => households.id, { onDelete: 'cascade' }),
    active: boolean('active').notNull(),
    reason: text('reason').notNull(),
    changedByUserId: uuid('changed_by_user_id').references(() => users.id),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'kill_switches_known',
      sql`${t.switchId} in ('KS-ALL','KS-PUBLISH','KS-AI','KS-CHAT','KS-DELIVERY','KS-SUBSTITUTION','KS-WEIGHT','KS-HOUSEHOLD')`,
    ),
    check(
      'kill_switches_household_scope',
      sql`(${t.switchId} = 'KS-HOUSEHOLD') = (${t.householdId} is not null)`,
    ),
    uniqueIndex('kill_switches_global')
      .on(t.switchId)
      .where(sql`${t.householdId} is null`),
    uniqueIndex('kill_switches_household')
      .on(t.switchId, t.householdId)
      .where(sql`${t.householdId} is not null`),
  ],
);

// ---- publication (M2-15 .. M2-18) --------------------------------------------------------------

/**
 * One row per household, bumped in the same transaction as any change to profiles, the diner
 * set, preferences or consents. Publication locks it and compares it with the bound revision.
 */
export const householdSafetyState = pgTable('household_safety_state', {
  householdId: uuid('household_id')
    .primaryKey()
    .references(() => households.id, { onDelete: 'cascade' }),
  revision: bigint('revision', { mode: 'number' }).notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Append-only. Only the publisher role inserts (T-SEC-006). */
export const validationRecords = pgTable(
  'validation_records',
  {
    id: id(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    outcome: validationOutcome('outcome').notNull(),
    reasonCodes: text('reason_codes').array().notNull(),
    evidenceRefs: jsonb('evidence_refs').notNull(),
    policyVersion: text('policy_version').notNull(),
    inputDigest: text('input_digest').notNull(),
    engineVersion: text('engine_version').notNull(),
    checks: jsonb('checks').notNull(),
    /** Exact versions the validation was bound to (revision, ingredient, evidence, rule versions). */
    bound: jsonb('bound').notNull(),
    householdSafetyRevision: bigint('household_safety_revision', { mode: 'number' }).notNull(),
    aiRunId: uuid('ai_run_id'),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('validation_records_id_outcome').on(t.id, t.outcome),
    check('validation_records_digest', sql`${t.inputDigest} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const recommendationVersions = pgTable(
  'recommendation_versions',
  {
    id: id(),
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    planSlot: text('plan_slot').notNull(),
    validationRecordId: uuid('validation_record_id').notNull(),
    /** Always PASS: the composite foreign key ties it to the record's outcome. */
    validationOutcome: validationOutcome('validation_outcome').notNull(),
    status: recommendationStatus('status').notNull().default('current'),
    /** Structured content only: IDs, versions, quantities and portions. Never prose. */
    content: jsonb('content').notNull(),
    ingredientVersionIds: uuid('ingredient_version_ids').array().notNull(),
    householdSafetyRevision: bigint('household_safety_revision', { mode: 'number' }).notNull(),
    policyVersion: text('policy_version').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    invalidatedReason: text('invalidated_reason'),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'recommendation_versions_validation_pass',
      columns: [t.validationRecordId, t.validationOutcome],
      foreignColumns: [validationRecords.id, validationRecords.outcome],
    }),
    check('recommendation_versions_pass_only', sql`${t.validationOutcome} = 'PASS'`),
    uniqueIndex('recommendation_versions_one_current')
      .on(t.householdId, t.planSlot)
      .where(sql`${t.status} = 'current'`),
    index('recommendation_versions_ingredients').using('gin', t.ingredientVersionIds),
  ],
);

/** Blocked attempts and other safety signals; no raw health values. */
export const safetyEvents = pgTable(
  'safety_events',
  {
    id: id(),
    householdId: uuid('household_id').references(() => households.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    reasonCodes: text('reason_codes').array().notNull(),
    inputDigest: text('input_digest'),
    details: jsonb('details').notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index('safety_events_household').on(t.householdId, t.createdAt)],
);

export const incidentRecords = pgTable(
  'incident_records',
  {
    id: id(),
    householdId: uuid('household_id').references(() => households.id, { onDelete: 'set null' }),
    severity: text('severity').notNull(),
    status: text('status').notNull().default('open'),
    /** Neutral summary; no diagnosis or health detail. */
    summary: text('summary').notNull(),
    openedByUserId: uuid('opened_by_user_id').references(() => users.id),
    createdAt: createdAt(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    check('incident_records_severity', sql`${t.severity} in ('critical','high','medium','low')`),
    check('incident_records_status', sql`${t.status} in ('open','triage','mitigated','closed')`),
  ],
);
