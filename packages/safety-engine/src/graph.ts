/**
 * Ingredient-graph resolution (SAFETY_ENGINE.md §6.1, pipeline step 7). Pure and total.
 *
 * Properties (T-SAF-010, T-SAF-011): terminates within maxNodes visits; fails closed (any
 * malformed or unresolved node makes every consuming check BLOCK); unresolved nodes are explicit
 * with their path; deterministic (components visited in sorted ID order); shared diamonds are
 * allowed, only a node repeated on its own ancestor path is a cycle; composition comes only from
 * reviewed component lists.
 */
import type { ReasonCode } from '@familylife/shared';
import type { GraphLimits, IngredientCatalogSnapshot, IngredientVersionSnapshot } from './catalog';

export interface ResolvedNode {
  id: string;
  ingredientId: string;
  kind: 'leaf' | 'compound';
  categories: readonly string[];
  formulationRef: string | null;
  /** Routes from a root to this node, root first, ending with this node. Capped per node. */
  paths: string[][];
}

export interface UnresolvedNode {
  id: string;
  path: string[];
  reason: ReasonCode;
}

export interface ResolvedGraph {
  /** Every approved node reached (leaves and compounds), sorted by ID. */
  nodes: ResolvedNode[];
  /** IDs of approved leaves, sorted. */
  leaves: string[];
  unresolved: UnresolvedNode[];
  malformed: boolean;
  reasonCodes: ReasonCode[];
}

/** Paths kept per node, so diamonds cannot blow up memory; the walk itself is bounded by maxNodes. */
const MAX_PATHS_PER_NODE = 8;
const MAX_ALLOWED_DEPTH = 64;
const MAX_ALLOWED_NODES = 100_000;

export function isComplete(graph: ResolvedGraph): boolean {
  return !graph.malformed && graph.unresolved.length === 0;
}

export function resolveIngredientGraph(input: {
  roots: readonly string[];
  catalog: IngredientCatalogSnapshot;
  limits: GraphLimits;
}): ResolvedGraph {
  try {
    return resolve(input);
  } catch {
    return {
      nodes: [],
      leaves: [],
      unresolved: [],
      malformed: true,
      reasonCodes: ['GRAPH_MALFORMED'],
    };
  }
}

function resolve(input: {
  roots: readonly string[];
  catalog: IngredientCatalogSnapshot;
  limits: GraphLimits;
}): ResolvedGraph {
  const codes = new Set<ReasonCode>();
  const nodes = new Map<string, ResolvedNode>();
  const unresolved: UnresolvedNode[] = [];
  let malformed = false;
  let visits = 0;
  let stopped = false;

  const { maxDepth, maxNodes } = input.limits;
  if (
    !Number.isInteger(maxDepth) ||
    !Number.isInteger(maxNodes) ||
    maxDepth < 1 ||
    maxNodes < 1 ||
    maxDepth > MAX_ALLOWED_DEPTH ||
    maxNodes > MAX_ALLOWED_NODES
  ) {
    return {
      nodes: [],
      leaves: [],
      unresolved: [],
      malformed: true,
      reasonCodes: ['GRAPH_MALFORMED'],
    };
  }
  if (!Array.isArray(input.roots) || input.roots.length === 0) {
    return {
      nodes: [],
      leaves: [],
      unresolved: [],
      malformed: true,
      reasonCodes: ['GRAPH_MALFORMED'],
    };
  }

  const markMalformed = (code: ReasonCode) => {
    malformed = true;
    codes.add(code);
  };
  const markUnresolved = (id: string, path: string[], reason: ReasonCode) => {
    unresolved.push({ id, path: [...path, id], reason });
    codes.add(reason);
  };

  const versions = input.catalog.versions;
  const lookup = (id: string): IngredientVersionSnapshot | undefined =>
    Object.prototype.hasOwnProperty.call(versions, id) ? versions[id] : undefined;

  const walk = (id: string, path: string[]): void => {
    if (stopped) return;
    visits += 1;
    if (visits > maxNodes) {
      markMalformed('GRAPH_NODE_LIMIT_EXCEEDED');
      stopped = true;
      return;
    }
    if (typeof id !== 'string' || id.length === 0) {
      markMalformed('GRAPH_MALFORMED');
      return;
    }
    const v = lookup(id);
    if (!v) {
      markUnresolved(id, path, 'GRAPH_UNRESOLVED_NODE');
      return;
    }
    if (path.includes(id)) {
      markMalformed('GRAPH_CYCLE');
      return;
    }
    if (path.length >= maxDepth) {
      markMalformed('GRAPH_DEPTH_EXCEEDED');
      return;
    }
    if (v.id !== id) {
      markMalformed('GRAPH_MALFORMED');
      return;
    }
    if (v.reviewStatus === 'revoked') {
      markUnresolved(id, path, 'GRAPH_VERSION_REVOKED');
      return;
    }
    if (v.reviewStatus !== 'approved') {
      markUnresolved(id, path, 'GRAPH_VERSION_NOT_APPROVED');
      return;
    }

    const fullPath = [...path, id];
    const existing = nodes.get(id);
    if (existing) {
      if (existing.paths.length < MAX_PATHS_PER_NODE) existing.paths.push(fullPath);
    } else {
      nodes.set(id, {
        id,
        ingredientId: v.ingredientId,
        kind: v.kind,
        categories: [...v.categories],
        formulationRef: v.formulationRef,
        paths: [fullPath],
      });
    }

    if (v.kind === 'leaf') {
      if (v.components.length > 0) markMalformed('GRAPH_MALFORMED');
      return;
    }
    if (v.kind !== 'compound') {
      markMalformed('GRAPH_MALFORMED');
      return;
    }
    if (!v.compositionKnown || v.components.length === 0) {
      markUnresolved(id, path, 'GRAPH_COMPOSITION_UNKNOWN');
      return;
    }
    const seen = new Set<string>();
    for (const c of v.components) {
      const q = c.quantityGrams;
      if (
        typeof c.ingredientVersionId !== 'string' ||
        c.ingredientVersionId.length === 0 ||
        seen.has(c.ingredientVersionId) ||
        (q !== null && (typeof q !== 'number' || !Number.isFinite(q) || q <= 0))
      ) {
        markMalformed('GRAPH_MALFORMED');
        return;
      }
      seen.add(c.ingredientVersionId);
    }
    // Every component is walked, optional ones included (T-SAF-041). Sorted for determinism.
    for (const childId of [...seen].sort()) walk(childId, fullPath);
  };

  const seenRoots = new Set<string>();
  for (const root of [...input.roots].sort()) {
    if (seenRoots.has(root)) continue;
    seenRoots.add(root);
    walk(root, []);
  }

  const sortedNodes = [...nodes.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    nodes: sortedNodes,
    leaves: sortedNodes.filter((n) => n.kind === 'leaf').map((n) => n.id),
    unresolved,
    malformed,
    reasonCodes: [...codes].sort(),
  };
}
