import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GRAPH_LIMITS,
  type IngredientCatalogSnapshot,
  type IngredientVersionSnapshot,
} from './catalog';
import { isComplete, resolveIngredientGraph } from './graph';
import { C, I, catalog } from './test-fixtures';

// All data is synthetic (test-fixtures.ts).

function node(
  id: string,
  components: string[] = [],
  extra: Partial<IngredientVersionSnapshot> = {},
): IngredientVersionSnapshot {
  return {
    id,
    ingredientId: `ing:${id}`,
    version: 1,
    kind: components.length > 0 ? 'compound' : 'leaf',
    reviewStatus: 'approved',
    compositionKnown: true,
    categories: [],
    formulationRef: null,
    components: components.map((c) => ({
      ingredientVersionId: c,
      quantityGrams: 1,
      optional: false,
    })),
    ...extra,
  };
}

function cat(...nodes: IngredientVersionSnapshot[]): IngredientCatalogSnapshot {
  return { versions: Object.fromEntries(nodes.map((n) => [n.id, n])) };
}

const resolve = (
  roots: string[],
  c: IngredientCatalogSnapshot = catalog,
  limits = DEFAULT_GRAPH_LIMITS,
) => resolveIngredientGraph({ roots, catalog: c, limits });

describe('resolveIngredientGraph', () => {
  it('expands a compound to its leaves with paths', () => {
    const g = resolve([C.walnutPesto]);
    expect(isComplete(g)).toBe(true);
    expect(g.leaves).toContain(I.walnut);
    expect(g.nodes.find((n) => n.id === I.walnut)?.paths[0]).toEqual([C.walnutPesto, I.walnut]);
  });

  it('finds an ingredient nested two levels deep and records the path (T-SAF-010)', () => {
    const g = resolve([C.potatoSalad]);
    expect(isComplete(g)).toBe(true);
    expect(g.nodes.find((n) => n.id === I.eggYolk)?.paths[0]).toEqual([
      C.potatoSalad,
      C.mayonnaise,
      I.eggYolk,
    ]);
  });

  it('walks optional components too (T-SAF-041)', () => {
    const g = resolve([C.riceBowlWithGarnish]);
    expect(g.leaves).toContain(I.walnut);
  });

  it('reports a generic compound with no reviewed composition as unresolved (T-SAF-009)', () => {
    for (const generic of [C.genericPesto, C.genericDressing, C.genericGranola]) {
      const g = resolve([I.rice, generic]);
      expect(isComplete(g)).toBe(false);
      expect(g.unresolved).toEqual([
        { id: generic, path: [generic], reason: 'GRAPH_COMPOSITION_UNKNOWN' },
      ]);
    }
  });

  it('reports a dangling reference as unresolved with its path', () => {
    const c = cat(node('a', ['missing']));
    const g = resolve(['a'], c);
    expect(g.unresolved).toEqual([
      { id: 'missing', path: ['a', 'missing'], reason: 'GRAPH_UNRESOLVED_NODE' },
    ]);
  });

  it('detects a cycle', () => {
    const c = cat(node('a', ['b']), node('b', ['c']), node('c', ['a']));
    const g = resolve(['a'], c);
    expect(g.malformed).toBe(true);
    expect(g.reasonCodes).toContain('GRAPH_CYCLE');
  });

  it('detects a self reference', () => {
    const g = resolve(['a'], cat(node('a', ['a'])));
    expect(g.reasonCodes).toContain('GRAPH_CYCLE');
  });

  it('allows a shared diamond, which is not a cycle', () => {
    const c = cat(
      node('top', ['l', 'r']),
      node('l', ['shared']),
      node('r', ['shared']),
      node('shared'),
    );
    const g = resolve(['top'], c);
    expect(isComplete(g)).toBe(true);
    expect(g.nodes.find((n) => n.id === 'shared')?.paths).toHaveLength(2);
  });

  it('enforces the depth limit', () => {
    const chain = Array.from({ length: 6 }, (_, i) => node(`n${i}`, i < 5 ? [`n${i + 1}`] : []));
    const g = resolve(['n0'], cat(...chain), { maxDepth: 3, maxNodes: 100 });
    expect(g.reasonCodes).toContain('GRAPH_DEPTH_EXCEEDED');
    expect(isComplete(g)).toBe(false);
  });

  it('enforces the node limit and stops', () => {
    const wide = node(
      'root',
      Array.from({ length: 50 }, (_, i) => `leaf${i}`),
    );
    const leaves = Array.from({ length: 50 }, (_, i) => node(`leaf${i}`));
    const g = resolve(['root'], cat(wide, ...leaves), { maxDepth: 5, maxNodes: 10 });
    expect(g.reasonCodes).toContain('GRAPH_NODE_LIMIT_EXCEEDED');
  });

  it('treats unapproved and revoked versions as unresolved', () => {
    const c = cat(
      node('top', ['draft', 'gone']),
      node('draft', [], { reviewStatus: 'in_review' }),
      node('gone', [], { reviewStatus: 'revoked' }),
    );
    const g = resolve(['top'], c);
    expect(g.unresolved.map((u) => u.reason).sort()).toEqual([
      'GRAPH_VERSION_NOT_APPROVED',
      'GRAPH_VERSION_REVOKED',
    ]);
  });

  it('marks duplicate components, bad quantities and leaves with components as malformed', () => {
    const dup = cat({ ...node('a', ['b', 'b']) }, node('b'));
    expect(resolve(['a'], dup).reasonCodes).toContain('GRAPH_MALFORMED');

    const badQty = node('a', ['b']);
    const withBad = cat(
      { ...badQty, components: [{ ingredientVersionId: 'b', quantityGrams: -1, optional: false }] },
      node('b'),
    );
    expect(resolve(['a'], withBad).reasonCodes).toContain('GRAPH_MALFORMED');

    const leafWithKids = cat({ ...node('a', ['b']), kind: 'leaf' }, node('b'));
    expect(resolve(['a'], leafWithKids).reasonCodes).toContain('GRAPH_MALFORMED');
  });

  it('fails closed on empty roots and invalid limits', () => {
    expect(resolve([]).malformed).toBe(true);
    expect(resolve([I.rice], catalog, { maxDepth: 0, maxNodes: 10 }).malformed).toBe(true);
    expect(resolve([I.rice], catalog, { maxDepth: Number.NaN, maxNodes: 10 }).malformed).toBe(true);
  });

  it('does not trust inherited object keys as catalog entries', () => {
    const g = resolve(['toString', 'constructor'], cat());
    expect(g.unresolved.map((u) => u.reason)).toEqual([
      'GRAPH_UNRESOLVED_NODE',
      'GRAPH_UNRESOLVED_NODE',
    ]);
  });

  it('is deterministic regardless of root order', () => {
    const a = resolve([C.hummus, C.walnutPesto, I.rice]);
    const b = resolve([I.rice, C.walnutPesto, C.hummus]);
    expect(a).toEqual(b);
  });
});

/** Small seeded generator so the property tests are reproducible (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('resolveIngredientGraph properties (T-SAF-011)', () => {
  it('terminates, stays within the node limit and fails closed on random graphs', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const r = rng(seed);
      const size = 1 + Math.floor(r() * 25);
      const ids = Array.from({ length: size }, (_, i) => `g${i}`);
      const nodes = ids.map((id) => {
        const kids: string[] = [];
        const n = Math.floor(r() * 4);
        for (let k = 0; k < n; k += 1) {
          const roll = r();
          // mostly real ids (which may create cycles), sometimes dangling, sometimes duplicate
          kids.push(
            roll < 0.85
              ? ids[Math.floor(r() * size)]!
              : roll < 0.95
                ? `dangling${k}`
                : (kids[0] ?? 'x'),
          );
        }
        const status = r() < 0.05 ? 'revoked' : r() < 0.05 ? 'draft' : 'approved';
        return node(id, kids, { reviewStatus: status, compositionKnown: r() > 0.03 });
      });
      const limits = { maxDepth: 1 + Math.floor(r() * 8), maxNodes: 1 + Math.floor(r() * 200) };
      const g = resolve([ids[0]!], cat(...nodes), limits);

      expect(g.nodes.length).toBeLessThanOrEqual(limits.maxNodes);
      if (g.malformed || g.unresolved.length > 0) {
        expect(isComplete(g)).toBe(false);
        expect(g.reasonCodes.length).toBeGreaterThan(0);
      } else {
        // A complete graph has no cycle on any recorded path.
        for (const n of g.nodes) for (const p of n.paths) expect(new Set(p).size).toBe(p.length);
      }
      expect(resolve([ids[0]!], cat(...nodes), limits)).toEqual(g);
    }
  });

  it('any graph containing a cycle reachable from the root is never complete', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const r = rng(seed * 7919);
      const len = 2 + Math.floor(r() * 6);
      const ids = Array.from({ length: len }, (_, i) => `c${i}`);
      const back = Math.floor(r() * len);
      const nodes = ids.map((id, i) => node(id, i < len - 1 ? [ids[i + 1]!] : [ids[back]!]));
      const g = resolve(['c0'], cat(...nodes), { maxDepth: 20, maxNodes: 1000 });
      expect(isComplete(g)).toBe(false);
      expect(g.reasonCodes).toContain('GRAPH_CYCLE');
    }
  });
});
