/**
 * Snapshot loader and curator helpers for the safety catalog (SAFETY_ENGINE.md §2, M2-06..M2-13).
 * The loader reads exact versions and returns the immutable snapshots the pure engine consumes.
 * Curator helpers run inside withCuratorTransaction; the database enforces draft-on-insert,
 * forward-only review status, a different approver and an audit row for every write.
 */
import { sql } from 'drizzle-orm';
import type {
  AllergenEvidenceRow,
  AllergenOntologySnapshot,
  GraphLimits,
  IngredientCatalogSnapshot,
  IngredientVersionSnapshot,
  KillSwitchRow,
  RuleSnapshot,
  SafetyPolicySnapshot,
} from '@familylife/safety-engine';
import type { EvidenceBasis, EvidenceState, ReviewStatus } from '@familylife/shared';
import type { UserTransaction } from './client';

type Row = Record<string, unknown>;
const rowsOf = (result: unknown): Row[] => result as Row[];
const textArray = (values: readonly string[]) =>
  sql`array(select jsonb_array_elements_text(${JSON.stringify(values)}::jsonb))`;

export type PolicySnapshot = SafetyPolicySnapshot & { version: string; graphLimits: GraphLimits };

/** The current safety policy version, or null when none is marked current. */
export async function loadPolicySnapshot(tx: UserTransaction): Promise<PolicySnapshot | null> {
  const policy = rowsOf(
    await tx.execute(sql`
      select version, graph_max_depth, graph_max_nodes, supported_age_bands::text[] as bands,
             reconfirmation_interval_days
      from safety_policy_versions where is_current`),
  )[0];
  if (!policy) return null;
  const rules = await loadRuleSnapshot(tx);
  return {
    version: String(policy['version']),
    supportedAgeBands: (policy['bands'] as SafetyPolicySnapshot['supportedAgeBands']) ?? [],
    reconfirmationIntervalDays:
      policy['reconfirmation_interval_days'] === null
        ? null
        : Number(policy['reconfirmation_interval_days']),
    ruleStatuses: Object.fromEntries(Object.entries(rules.rules).map(([id, r]) => [id, r.status])),
    graphLimits: {
      maxDepth: Number(policy['graph_max_depth']),
      maxNodes: Number(policy['graph_max_nodes']),
    },
  };
}

/** Current version and status of every rule. A rule absent here is unknown and blocks. */
export async function loadRuleSnapshot(tx: UserTransaction): Promise<RuleSnapshot> {
  const rows = rowsOf(
    await tx.execute(
      sql`select rule_id, version, status from nutrition_rules where is_current order by rule_id`,
    ),
  );
  return {
    rules: Object.fromEntries(
      rows.map((r) => [
        String(r['rule_id']),
        {
          version: String(r['version']),
          status: r['status'] as RuleSnapshot['rules'][string]['status'],
        },
      ]),
    ),
  };
}

/** Approved ontology rows only: allergen IDs, aliases and "member of" relationships. */
export async function loadOntologySnapshot(tx: UserTransaction): Promise<AllergenOntologySnapshot> {
  const allergenRows = rowsOf(
    await tx.execute(sql`select id from allergens where review_status = 'approved' order by id`),
  );
  const approved = new Set(allergenRows.map((r) => String(r['id'])));
  const aliasRows = rowsOf(
    await tx.execute(
      sql`select alias, allergen_id from allergen_aliases where review_status = 'approved' order by alias`,
    ),
  );
  const relRows = rowsOf(
    await tx.execute(sql`
      select child_id, parent_id from allergen_relationships
      where review_status = 'approved' order by child_id, parent_id`),
  );
  const memberOf: Record<string, string[]> = {};
  for (const r of relRows) {
    const child = String(r['child_id']);
    const parent = String(r['parent_id']);
    if (!approved.has(child) || !approved.has(parent)) continue;
    (memberOf[child] ??= []).push(parent);
  }
  return {
    allergenIds: [...approved],
    aliases: Object.fromEntries(
      aliasRows
        .filter((r) => approved.has(String(r['allergen_id'])))
        .map((r) => [String(r['alias']), String(r['allergen_id'])]),
    ),
    memberOf,
  };
}

/**
 * Every ingredient version reachable from `roots` within the depth limit, with components and
 * allergen evidence. Reading stops past maxNodes; anything not read is missing from the snapshot,
 * so the resolver reports it as unresolved and the plan blocks.
 */
export async function loadCatalogSnapshot(
  tx: UserTransaction,
  roots: readonly string[],
  limits: GraphLimits,
): Promise<{ catalog: IngredientCatalogSnapshot; evidence: AllergenEvidenceRow[] }> {
  const idRows = rowsOf(
    await tx.execute(sql`
      with recursive walk(id, depth) as (
        select iv.id, 0 from ingredient_versions iv where iv.id::text = any(${textArray(roots)})
        union
        select c.component_version_id, w.depth + 1
        from ingredient_components c join walk w on c.parent_version_id = w.id
        where w.depth < ${limits.maxDepth}
      )
      select distinct id::text as id from walk limit ${limits.maxNodes + 1}`),
  );
  const ids = idRows.map((r) => String(r['id']));
  if (ids.length === 0) return { catalog: { versions: {} }, evidence: [] };

  const versionRows = rowsOf(
    await tx.execute(sql`
      select id::text as id, ingredient_id, version, kind, review_status, composition_known,
             categories, formulation_id::text as formulation_id
      from ingredient_versions where id::text = any(${textArray(ids)})`),
  );
  const componentRows = rowsOf(
    await tx.execute(sql`
      select parent_version_id::text as parent, component_version_id::text as child,
             quantity_grams::text as grams, optional
      from ingredient_components where parent_version_id::text = any(${textArray(ids)})
      order by parent_version_id, component_version_id`),
  );
  const evidenceRows = rowsOf(
    await tx.execute(sql`
      select id::text as id, version, ingredient_version_id::text as ingredient_version_id,
             allergen_id, basis, state, review_status, stale
      from ingredient_allergen_evidence where ingredient_version_id::text = any(${textArray(ids)})
      order by id`),
  );

  const components = new Map<string, IngredientVersionSnapshot['components'][number][]>();
  for (const c of componentRows) {
    const list = components.get(String(c['parent'])) ?? [];
    list.push({
      ingredientVersionId: String(c['child']),
      quantityGrams: c['grams'] === null ? null : Number(c['grams']),
      optional: Boolean(c['optional']),
    });
    components.set(String(c['parent']), list);
  }
  const versions: Record<string, IngredientVersionSnapshot> = {};
  for (const v of versionRows) {
    const id = String(v['id']);
    versions[id] = {
      id,
      ingredientId: String(v['ingredient_id']),
      version: Number(v['version']),
      kind: v['kind'] as IngredientVersionSnapshot['kind'],
      reviewStatus: v['review_status'] as ReviewStatus,
      compositionKnown: Boolean(v['composition_known']),
      categories: (v['categories'] as string[]) ?? [],
      formulationRef: (v['formulation_id'] as string | null) ?? null,
      components: components.get(id) ?? [],
    };
  }
  return {
    catalog: { versions },
    evidence: evidenceRows.map((e) => ({
      id: String(e['id']),
      version: String(e['version']),
      ingredientVersionId: String(e['ingredient_version_id']),
      allergenId: String(e['allergen_id']),
      basis: e['basis'] as EvidenceBasis,
      state: e['state'] as EvidenceState,
      reviewStatus: e['review_status'] as ReviewStatus,
      stale: Boolean(e['stale']),
    })),
  };
}

export async function loadKillSwitchRows(tx: UserTransaction): Promise<KillSwitchRow[]> {
  return rowsOf(
    await tx.execute(sql`
      select switch_id, household_id::text as household_id, active from kill_switches
      order by switch_id, household_id`),
  ).map((r) => ({
    switchId: String(r['switch_id']),
    householdId: (r['household_id'] as string | null) ?? null,
    active: Boolean(r['active']),
  }));
}

/** The household's safety revision, or null if it cannot be read (not a member). */
export async function getHouseholdSafetyRevision(
  tx: UserTransaction,
  householdId: string,
): Promise<number | null> {
  const row = rowsOf(
    await tx.execute(
      sql`select revision from household_safety_state where household_id = ${householdId}`,
    ),
  )[0];
  return row ? Number(row['revision']) : null;
}

// ---- curator helpers (run inside withCuratorTransaction) -----------------------------------------

export async function createIngredient(
  tx: UserTransaction,
  id: string,
  label: string,
): Promise<void> {
  await tx.execute(sql`insert into ingredients (id, label) values (${id}, ${label})`);
}

export interface NewIngredientVersion {
  ingredientId: string;
  version: number;
  kind: 'leaf' | 'compound';
  compositionKnown: boolean;
  categories?: readonly string[];
  source: string;
  components?: readonly {
    ingredientVersionId: string;
    quantityGrams: number | null;
    optional?: boolean;
  }[];
}

/** Inserts a draft version and its components. Returns the new version ID. */
export async function createIngredientVersion(
  tx: UserTransaction,
  input: NewIngredientVersion,
): Promise<string> {
  const row = rowsOf(
    await tx.execute(sql`
      insert into ingredient_versions (ingredient_id, version, kind, composition_known, categories, source, created_by_user_id)
      values (${input.ingredientId}, ${input.version}, ${input.kind}, ${input.compositionKnown},
              ${textArray(input.categories ?? [])}, ${input.source}, app.current_user_id())
      returning id::text as id`),
  )[0];
  const id = String(row?.['id']);
  for (const c of input.components ?? []) {
    await tx.execute(sql`
      insert into ingredient_components (parent_version_id, component_version_id, quantity_grams, optional)
      values (${id}, ${c.ingredientVersionId}, ${c.quantityGrams}, ${c.optional ?? false})`);
  }
  return id;
}

export interface NewAllergenEvidence {
  ingredientVersionId: string;
  allergenId: string;
  basis: EvidenceBasis;
  state: EvidenceState;
  source: string;
  version?: number;
}

export async function addAllergenEvidence(
  tx: UserTransaction,
  input: NewAllergenEvidence,
): Promise<string> {
  const row = rowsOf(
    await tx.execute(sql`
      insert into ingredient_allergen_evidence
        (ingredient_version_id, allergen_id, basis, state, source, version, created_by_user_id)
      values (${input.ingredientVersionId}, ${input.allergenId}, ${input.basis}, ${input.state},
              ${input.source}, ${input.version ?? 1}, app.current_user_id())
      returning id::text as id`),
  )[0];
  return String(row?.['id']);
}

export async function addAllergenAlias(
  tx: UserTransaction,
  alias: string,
  allergenId: string,
): Promise<void> {
  await tx.execute(sql`
    insert into allergen_aliases (alias, allergen_id, created_by_user_id)
    values (${alias}, ${allergenId}, app.current_user_id())`);
}

export async function addAllergenRelationship(
  tx: UserTransaction,
  childId: string,
  parentId: string,
): Promise<void> {
  await tx.execute(sql`
    insert into allergen_relationships (child_id, parent_id, created_by_user_id)
    values (${childId}, ${parentId}, app.current_user_id())`);
}

export type ReviewedTable = 'ingredient_versions' | 'ingredient_allergen_evidence';

/** Moves review status. The database refuses backward moves and self-approval. */
export async function setReviewStatus(
  tx: UserTransaction,
  table: ReviewedTable,
  id: string,
  status: ReviewStatus,
): Promise<void> {
  const target =
    table === 'ingredient_versions' ? sql`ingredient_versions` : sql`ingredient_allergen_evidence`;
  const result = rowsOf(
    await tx.execute(
      sql`update ${target} set review_status = ${status} where id = ${id} returning id`,
    ),
  );
  if (result.length !== 1) throw new Error('review target not found');
}

export async function setAliasReviewStatus(
  tx: UserTransaction,
  alias: string,
  status: ReviewStatus,
): Promise<void> {
  await tx.execute(
    sql`update allergen_aliases set review_status = ${status} where alias = ${alias}`,
  );
}

export async function setRelationshipReviewStatus(
  tx: UserTransaction,
  childId: string,
  parentId: string,
  status: ReviewStatus,
): Promise<void> {
  await tx.execute(sql`
    update allergen_relationships set review_status = ${status}
    where child_id = ${childId} and parent_id = ${parentId}`);
}

export async function markEvidenceStale(tx: UserTransaction, id: string): Promise<void> {
  await tx.execute(sql`update ingredient_allergen_evidence set stale = true where id = ${id}`);
}

/** Audited; only ever restricts (§10). Runs as curator. */
export async function setKillSwitch(
  tx: UserTransaction,
  input: { switchId: string; householdId: string | null; active: boolean; reason: string },
): Promise<void> {
  await tx.execute(
    sql`select app.set_kill_switch(${input.switchId}, ${input.householdId}::uuid, ${input.active}, ${input.reason})`,
  );
}
