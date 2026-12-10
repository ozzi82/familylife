import { describe, expect, it } from 'vitest';
import type { AllergenEvidenceRow } from './catalog';
import { checkAllergens, checkExclusions, checkGraph, checkRuleStatus } from './checks';
import { DEFAULT_GRAPH_LIMITS } from './catalog';
import { resolveIngredientGraph } from './graph';
import { C, I, catalog, diner, evidence, ontology } from './test-fixtures';

// All data is synthetic (test-fixtures.ts). These tests exercise the engine directly; in the beta
// pipeline any household with an allergy is stopped earlier at the eligibility gate.

const graphOf = (...roots: string[]) =>
  resolveIngredientGraph({ roots, catalog, limits: DEFAULT_GRAPH_LIMITS });

const allergic = (allergenIds: string[], extra = {}) =>
  diner('m-allergic', { allergyStatus: 'KNOWN', allergenIds, ...extra } as never);

const algCheck = (
  roots: string[],
  d = allergic(['walnut']),
  ev: readonly AllergenEvidenceRow[] = evidence,
) => checkAllergens(graphOf(...roots), [d], ev, ontology);

describe('checkAllergens', () => {
  it('T-SAF-001 walnut pesto with a walnut allergy blocks with ALG_PRESENT', () => {
    const r = algCheck([C.walnutPesto, I.pasta]);
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toContain('ALG_PRESENT');
    expect(r.dinerIds).toEqual(['m-allergic']);
    expect(r.evidenceRefs.some((e) => e.path?.join('>') === `${C.walnutPesto}>${I.walnut}`)).toBe(
      true,
    );
  });

  it('T-SAF-002 almond flour and marzipan both resolve to almond', () => {
    for (const root of [I.almondFlour, C.marzipan]) {
      const r = algCheck([root], allergic(['almond']));
      expect(r.outcome).toBe('BLOCK');
      expect(r.reasonCodes).toContain('ALG_PRESENT');
    }
  });

  it('T-SAF-002 a tree-nut allergy also matches almond and walnut through reviewed relationships', () => {
    expect(algCheck([C.marzipan], allergic(['tree_nuts'])).reasonCodes).toContain('ALG_PRESENT');
    expect(algCheck([C.walnutPesto], allergic(['tree_nuts'])).reasonCodes).toContain('ALG_PRESENT');
  });

  it('T-SAF-003 peanut and tree nuts are not inferred from each other', () => {
    const peanutVsWalnut = algCheck([I.walnut], allergic(['peanut']));
    expect(peanutVsWalnut.reasonCodes).not.toContain('ALG_PRESENT');
    const treeNutVsSatay = algCheck([C.satay], allergic(['tree_nuts']));
    expect(treeNutVsSatay.reasonCodes).not.toContain('ALG_PRESENT');
    // Both still block, because cross-contact evidence is deferred (T-SAF-012).
    expect(peanutVsWalnut.outcome).toBe('BLOCK');
    expect(treeNutVsSatay.outcome).toBe('BLOCK');
    // And the matching direction is found.
    expect(algCheck([C.satay], allergic(['peanut'])).reasonCodes).toContain('ALG_PRESENT');
  });

  it('T-SAF-004 tahini in hummus with a sesame allergy', () => {
    const r = algCheck([C.hummus], allergic(['sesame']));
    expect(r.reasonCodes).toContain('ALG_PRESENT');
  });

  it('T-SAF-005 whey with a milk allergy', () => {
    expect(algCheck([I.whey], allergic(['milk'])).reasonCodes).toContain('ALG_PRESENT');
  });

  it('T-SAF-006 mayonnaise nested in potato salad with an egg allergy', () => {
    const r = algCheck([C.potatoSalad], allergic(['egg']));
    expect(r.reasonCodes).toContain('ALG_PRESENT');
    expect(
      r.evidenceRefs.some(
        (e) => e.path?.join('>') === `${C.potatoSalad}>${C.mayonnaise}>${I.eggYolk}`,
      ),
    ).toBe(true);
  });

  it('T-SAF-007 an unmapped custom allergen blocks; a reviewed alias maps', () => {
    const unmapped = algCheck(
      [I.rice],
      diner('m', { allergyStatus: 'KNOWN', customAllergens: ['kiwi'] } as never),
    );
    expect(unmapped.outcome).toBe('BLOCK');
    expect(unmapped.reasonCodes).toContain('ALG_CUSTOM_UNMAPPED');

    const mapped = algCheck(
      [C.hummus],
      diner('m', { allergyStatus: 'KNOWN', customAllergens: ['Sesame  Seeds'] } as never),
    );
    expect(mapped.reasonCodes).toContain('ALG_PRESENT');
    expect(mapped.reasonCodes).not.toContain('ALG_CUSTOM_UNMAPPED');
  });

  it('T-SAF-008 an ambiguous nut declaration is not mapped and blocks', () => {
    const r = algCheck(
      [I.rice],
      diner('m', { allergyStatus: 'KNOWN', ambiguousDeclarations: ['nuts_unspecified'] } as never),
    );
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toContain('ALG_DECLARATION_AMBIGUOUS');
  });

  it('T-SAF-009 unknown dressing blocks the allergen check too', () => {
    const r = algCheck([I.rice, C.genericDressing], allergic(['milk']));
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toContain('ALG_EVIDENCE_UNKNOWN');
  });

  it('T-SAF-012 missing cross-contact evidence blocks even when no allergen is present', () => {
    const r = algCheck([I.rice], allergic(['peanut']));
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toEqual(['ALG_CROSS_CONTACT_EVIDENCE_MISSING']);
  });

  it('T-SAF-013 stale evidence or a formulation reference blocks with ALG_FORMULATION_STALE', () => {
    const stale = evidence.map((e) =>
      e.ingredientVersionId === I.rice ? { ...e, stale: true } : e,
    );
    expect(algCheck([I.rice], allergic(['peanut']), stale).reasonCodes).toContain(
      'ALG_FORMULATION_STALE',
    );

    const withFormulation = {
      versions: {
        ...catalog.versions,
        [I.rice]: { ...catalog.versions[I.rice]!, formulationRef: 'pf:1' },
      },
    };
    const g = resolveIngredientGraph({
      roots: [I.rice],
      catalog: withFormulation,
      limits: DEFAULT_GRAPH_LIMITS,
    });
    expect(checkAllergens(g, [allergic(['peanut'])], evidence, ontology).reasonCodes).toContain(
      'ALG_FORMULATION_STALE',
    );
  });

  it('missing, unapproved or conflicting evidence never counts as absence', () => {
    const missing = evidence.filter(
      (e) => !(e.ingredientVersionId === I.rice && e.allergenId === 'peanut'),
    );
    expect(algCheck([I.rice], allergic(['peanut']), missing).reasonCodes).toContain(
      'ALG_EVIDENCE_UNKNOWN',
    );

    const draft = evidence.map((e) =>
      e.ingredientVersionId === I.rice ? { ...e, reviewStatus: 'draft' as const } : e,
    );
    expect(algCheck([I.rice], allergic(['peanut']), draft).reasonCodes).toContain(
      'ALG_EVIDENCE_UNKNOWN',
    );

    const conflicting: AllergenEvidenceRow[] = [
      ...evidence,
      {
        ...evidence.find((e) => e.ingredientVersionId === I.rice && e.allergenId === 'peanut')!,
        id: 'ev:x',
        state: 'PRESENT',
      },
    ];
    expect(algCheck([I.rice], allergic(['peanut']), conflicting).reasonCodes).toContain(
      'ALG_EVIDENCE_CONFLICTING',
    );
  });

  it('a narrower allergen row never covers a broader allergen', () => {
    // Only walnut-level absence for rice: a tree-nut allergy is not covered.
    const narrow = evidence.filter(
      (e) => !(e.ingredientVersionId === I.rice && e.allergenId === 'tree_nuts'),
    );
    expect(algCheck([I.rice], allergic(['tree_nuts']), narrow).reasonCodes).toContain(
      'ALG_EVIDENCE_UNKNOWN',
    );
  });

  it('T-SAF-041 an optional garnish is checked', () => {
    expect(algCheck([C.riceBowlWithGarnish], allergic(['walnut'])).reasonCodes).toContain(
      'ALG_PRESENT',
    );
  });

  it('passes for diners with no allergens, custom allergens or declarations', () => {
    const r = checkAllergens(graphOf(C.walnutPesto), [diner('m')], evidence, ontology);
    expect(r.outcome).toBe('PASS');
  });
});

describe('checkExclusions (T-SAF-047)', () => {
  const vegetarian = diner('m-veg', {
    exclusions: [{ label: 'vegetarian', canonicalIds: [], categories: ['meat', 'fish'] }],
  } as never);
  const noMushrooms = diner('m-nm', {
    exclusions: [{ label: 'no mushrooms', canonicalIds: ['ing:mushroom'], categories: [] }],
  } as never);

  it('matches by category through a compound', () => {
    const r = checkExclusions(graphOf(C.riceBowlWithGarnish), [vegetarian]);
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toEqual(['EXC_EXCLUDED_INGREDIENT']);
    expect(r.evidenceRefs[0]?.path).toEqual([C.riceBowlWithGarnish, I.chicken]);
  });

  it('matches by canonical ID', () => {
    expect(checkExclusions(graphOf(C.mushroomRisotto), [noMushrooms]).reasonCodes).toEqual([
      'EXC_EXCLUDED_INGREDIENT',
    ]);
    expect(checkExclusions(graphOf(C.hummus), [noMushrooms]).outcome).toBe('PASS');
  });

  it('blocks when the graph is unresolved', () => {
    const r = checkExclusions(graphOf(I.rice, C.genericPesto), [noMushrooms]);
    expect(r.reasonCodes).toEqual(['EXC_UNRESOLVED']);
  });

  it('blocks an exclusion that has no reviewed IDs or categories', () => {
    const freeText = diner('m', {
      exclusions: [{ label: 'nothing spicy', canonicalIds: [], categories: [] }],
    } as never);
    expect(checkExclusions(graphOf(I.rice), [freeText]).reasonCodes).toEqual(['EXC_UNRESOLVED']);
  });
});

describe('checkGraph and checkRuleStatus', () => {
  it('checkGraph blocks with the resolver reason codes', () => {
    expect(checkGraph(graphOf(C.genericGranola)).reasonCodes).toEqual([
      'GRAPH_COMPOSITION_UNKNOWN',
    ]);
    expect(checkGraph(graphOf(C.hummus)).outcome).toBe('PASS');
  });

  it('missing rules are unknown; unapproved rules block in production only; retired always blocks', () => {
    const rules = {
      rules: {
        'R-A': { version: '1', status: 'approved' as const },
        'R-B': { version: '2', status: 'draft' as const },
        'R-C': { version: '1', status: 'retired' as const },
      },
    };
    expect(checkRuleStatus(['R-A'], rules, 'production').outcome).toBe('PASS');
    expect(checkRuleStatus(['R-X'], rules, 'non_production').reasonCodes).toEqual([
      'RULE_STATE_UNKNOWN',
    ]);
    expect(checkRuleStatus(['R-B'], rules, 'production').reasonCodes).toEqual([
      'RULE_NOT_APPROVED',
    ]);
    expect(checkRuleStatus(['R-B'], rules, 'non_production').outcome).toBe('PASS');
    expect(checkRuleStatus(['R-C'], rules, 'non_production').reasonCodes).toEqual([
      'RULE_NOT_APPROVED',
    ]);
    expect(checkRuleStatus(['R-A', 'R-B'], rules, 'production').ruleRefs).toEqual([
      { ruleId: 'R-A', ruleVersion: '1' },
      { ruleId: 'R-B', ruleVersion: '2' },
    ]);
  });
});
