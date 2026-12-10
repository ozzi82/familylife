/**
 * Individual checks (SAFETY_ENGINE.md §6.2, pipeline step 8). Pure and total; every check runs
 * for every diner and every component, and fails closed on an incomplete graph.
 */
import type {
  CheckId,
  CheckResult,
  DinerSafetyProfile,
  EvidenceRef,
  ReasonCode,
} from '@familylife/shared';
import { normalizeAlias, type AllergenEvidenceRow, type AllergenOntologySnapshot } from './catalog';
import { isComplete, type ResolvedGraph, type ResolvedNode } from './graph';

const sortCodes = (codes: Iterable<ReasonCode>): ReasonCode[] => [...new Set(codes)].sort();

function result(
  check: CheckId,
  codes: Iterable<ReasonCode>,
  evidenceRefs: EvidenceRef[],
  dinerIds: Iterable<string>,
): CheckResult {
  const reasonCodes = sortCodes(codes);
  return {
    check,
    outcome: reasonCodes.length > 0 ? 'BLOCK' : 'PASS',
    reasonCodes,
    evidenceRefs,
    dinerIds: [...new Set(dinerIds)].sort(),
    ruleRefs: [],
  };
}

export function blockedCheck(check: CheckId, code: ReasonCode): CheckResult {
  return result(check, [code], [], []);
}

function graphRefs(graph: ResolvedGraph): EvidenceRef[] {
  return graph.unresolved.map((u) => ({
    table: 'ingredient_versions',
    id: u.id,
    version: u.reason,
    path: u.path,
  }));
}

/** The graph check itself: BLOCK when malformed or when any node is unresolved. */
export function checkGraph(graph: ResolvedGraph): CheckResult {
  if (isComplete(graph)) return result('graph', [], [], []);
  const codes = graph.reasonCodes.length > 0 ? graph.reasonCodes : (['GRAPH_MALFORMED'] as const);
  return result('graph', codes, graphRefs(graph), []);
}

/**
 * Preference exclusions through the graph (T-SAF-047). A match on any node, leaf or compound,
 * at any depth blocks. An exclusion with no reviewed IDs or categories cannot be checked.
 */
export function checkExclusions(
  graph: ResolvedGraph,
  diners: readonly DinerSafetyProfile[],
): CheckResult {
  const codes = new Set<ReasonCode>();
  const refs: EvidenceRef[] = [];
  const affected = new Set<string>();
  const anyExclusions = diners.some((d) => d.exclusions.length > 0);

  if (anyExclusions && !isComplete(graph)) {
    for (const d of diners) if (d.exclusions.length > 0) affected.add(d.memberId);
    return result('exclusions', ['EXC_UNRESOLVED'], graphRefs(graph), affected);
  }

  for (const diner of diners) {
    for (const exclusion of diner.exclusions) {
      if (exclusion.canonicalIds.length === 0 && exclusion.categories.length === 0) {
        codes.add('EXC_UNRESOLVED');
        affected.add(diner.memberId);
        continue;
      }
      for (const node of graph.nodes) {
        const hit =
          exclusion.canonicalIds.includes(node.ingredientId) ||
          node.categories.some((c) => exclusion.categories.includes(c));
        if (hit) {
          codes.add('EXC_EXCLUDED_INGREDIENT');
          affected.add(diner.memberId);
          refs.push({
            table: 'ingredient_versions',
            id: node.id,
            version: node.ingredientId,
            path: node.paths[0] ?? [],
          });
        }
      }
    }
  }
  return result('exclusions', codes, refs, affected);
}

/** Allergen IDs related to `id` by reviewed "member of" rows: the ID itself, its ancestors and descendants. */
function relatedAllergens(
  id: string,
  ontology: AllergenOntologySnapshot,
): {
  self: string;
  ancestors: Set<string>;
  descendants: Set<string>;
} {
  const ancestors = new Set<string>();
  const stack = [...(ontology.memberOf[id] ?? [])];
  while (stack.length > 0 && ancestors.size < 1000) {
    const next = stack.pop()!;
    if (next === id || ancestors.has(next)) continue;
    ancestors.add(next);
    stack.push(...(ontology.memberOf[next] ?? []));
  }
  const descendants = new Set<string>();
  let grew = true;
  while (grew && descendants.size < 1000) {
    grew = false;
    for (const [child, parents] of Object.entries(ontology.memberOf)) {
      if (child === id || descendants.has(child)) continue;
      if (parents.some((p) => p === id || descendants.has(p))) {
        descendants.add(child);
        grew = true;
      }
    }
  }
  return { self: id, ancestors, descendants };
}

/**
 * Allergen check (T-SAF-001..013). For each diner allergen and each node, only reviewed
 * evidence counts. A leaf needs an approved, current INHERENT row for the allergen (or a broader
 * allergen it belongs to) saying NO_KNOWN_PRESENCE; anything else blocks. Product formulation
 * and cross-contact ingestion are deferred (AS-16), so for any diner with an allergen they always
 * evaluate to UNKNOWN and block. Peanut and tree nuts are related only if an ontology row says so.
 */
export function checkAllergens(
  graph: ResolvedGraph,
  diners: readonly DinerSafetyProfile[],
  evidence: readonly AllergenEvidenceRow[],
  ontology: AllergenOntologySnapshot,
): CheckResult {
  const codes = new Set<ReasonCode>();
  const refs: EvidenceRef[] = [];
  const affected = new Set<string>();
  const block = (dinerId: string, code: ReasonCode, ref?: EvidenceRef) => {
    codes.add(code);
    affected.add(dinerId);
    if (ref) refs.push(ref);
  };

  const known = new Set(ontology.allergenIds);
  const byNode = new Map<string, AllergenEvidenceRow[]>();
  for (const row of evidence) {
    const list = byNode.get(row.ingredientVersionId) ?? [];
    list.push(row);
    byNode.set(row.ingredientVersionId, list);
  }

  for (const diner of diners) {
    const allergens = new Set<string>(diner.allergenIds);
    if (diner.ambiguousDeclarations.length > 0) block(diner.memberId, 'ALG_DECLARATION_AMBIGUOUS');
    for (const custom of diner.customAllergens) {
      const mapped = ontology.aliases[normalizeAlias(custom)];
      if (mapped && known.has(mapped)) allergens.add(mapped);
      else block(diner.memberId, 'ALG_CUSTOM_UNMAPPED');
    }
    if (allergens.size === 0) continue;

    if (!isComplete(graph)) {
      for (const ref of graphRefs(graph)) refs.push(ref);
      block(diner.memberId, 'ALG_EVIDENCE_UNKNOWN');
      continue;
    }

    for (const allergenId of [...allergens].sort()) {
      if (!known.has(allergenId)) {
        block(diner.memberId, 'ALG_EVIDENCE_UNKNOWN');
        continue;
      }
      const rel = relatedAllergens(allergenId, ontology);
      const relevant = (id: string) =>
        id === rel.self || rel.ancestors.has(id) || rel.descendants.has(id);

      for (const node of graph.nodes) {
        evaluateNode(node, allergenId, rel, relevant, byNode.get(node.id) ?? [], (code, row) =>
          block(
            diner.memberId,
            code,
            row
              ? {
                  table: 'ingredient_allergen_evidence',
                  id: row.id,
                  version: row.version,
                  path: node.paths[0] ?? [],
                }
              : {
                  table: 'ingredient_versions',
                  id: node.id,
                  version: allergenId,
                  path: node.paths[0] ?? [],
                },
          ),
        );
      }
    }
  }
  return result('allergens', codes, refs, affected);
}

function evaluateNode(
  node: ResolvedNode,
  allergenId: string,
  rel: { self: string; ancestors: Set<string>; descendants: Set<string> },
  relevant: (id: string) => boolean,
  rows: readonly AllergenEvidenceRow[],
  block: (code: ReasonCode, row?: AllergenEvidenceRow) => void,
): void {
  const usable = rows.filter((r) => relevant(r.allergenId));

  // Deferred bases: formulation references and cross-contact evidence cannot be relied on (AS-16).
  if (node.formulationRef !== null) block('ALG_FORMULATION_STALE');
  for (const r of usable) {
    if (r.basis === 'PRODUCT_FORMULATION') block('ALG_FORMULATION_STALE', r);
  }
  // Cross-contact ingestion is not enabled, so no row can establish absence (T-SAF-012).
  // Missing precautionary labels are never proof of absence.
  if (node.kind === 'leaf') block('ALG_CROSS_CONTACT_EVIDENCE_MISSING');
  for (const r of usable) {
    if (r.basis === 'CROSS_CONTACT' && r.state !== 'NO_KNOWN_PRESENCE') {
      block('ALG_POSSIBLE_CROSS_CONTACT', r);
    }
  }

  const inherent = usable.filter((r) => r.basis === 'INHERENT');
  const trusted = inherent.filter((r) => r.reviewStatus === 'approved' && !r.stale);
  // Stale evidence of any basis is never relied on (T-SAF-013).
  for (const r of usable) {
    if (r.stale) block('ALG_FORMULATION_STALE', r);
  }
  for (const r of trusted) {
    if (r.state === 'PRESENT') block('ALG_PRESENT', r);
    else if (r.state === 'POSSIBLE_CROSS_CONTACT') block('ALG_POSSIBLE_CROSS_CONTACT', r);
    else if (r.state === 'CONFLICTING') block('ALG_EVIDENCE_CONFLICTING', r);
    else if (r.state === 'UNKNOWN') block('ALG_EVIDENCE_UNKNOWN', r);
  }
  const states = new Set(trusted.filter((r) => r.allergenId === allergenId).map((r) => r.state));
  if (states.has('PRESENT') && states.has('NO_KNOWN_PRESENCE')) block('ALG_EVIDENCE_CONFLICTING');

  // A leaf must be covered by an explicit reviewed absence for this allergen or a broader one.
  // A row for a narrower allergen (walnut) never covers a broader one (tree nuts).
  if (node.kind === 'leaf') {
    const covered = trusted.some(
      (r) =>
        r.state === 'NO_KNOWN_PRESENCE' &&
        (r.allergenId === rel.self || rel.ancestors.has(r.allergenId)),
    );
    if (!covered) block('ALG_EVIDENCE_UNKNOWN');
  }
}

export interface RuleSnapshot {
  /** Rule ID to its bound version and status; a missing entry means the state is unknown. */
  rules: Readonly<
    Record<string, { version: string; status: 'draft' | 'in_review' | 'approved' | 'retired' }>
  >;
}

/** Every required rule must be present and, in production mode, approved (T-SAF-039). */
export function checkRuleStatus(
  required: readonly string[],
  rules: RuleSnapshot,
  mode: 'production' | 'non_production',
): CheckResult {
  const codes = new Set<ReasonCode>();
  const ruleRefs: CheckResult['ruleRefs'] = [];
  for (const ruleId of [...new Set(required)].sort()) {
    const rule = rules.rules[ruleId];
    if (!rule) {
      codes.add('RULE_STATE_UNKNOWN');
      continue;
    }
    ruleRefs.push({ ruleId, ruleVersion: rule.version });
    if (rule.status === 'retired') codes.add('RULE_NOT_APPROVED');
    else if (rule.status !== 'approved' && mode === 'production') codes.add('RULE_NOT_APPROVED');
  }
  return { ...result('rule_status', codes, [], []), ruleRefs };
}
