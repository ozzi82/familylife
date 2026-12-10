import { describe, expect, it } from 'vitest';
import type { CheckResult } from '@familylife/shared';
import { DEFAULT_GRAPH_LIMITS } from './catalog';
import { C, I, catalog, diner, evidence, ontology } from './test-fixtures';
import {
  PENDING_CHECKS,
  canonicalJson,
  combineResults,
  computeInputDigest,
  validatePlan,
  type PlanValidationInput,
} from './validation';

// All data is synthetic. Policy values are labelled test fixtures, not clinical values (AS-23).

const pass = (check: CheckResult['check'] = 'graph'): CheckResult => ({
  check,
  outcome: 'PASS',
  reasonCodes: [],
  evidenceRefs: [],
  dinerIds: [],
  ruleRefs: [],
});

describe('combineResults (§6.3)', () => {
  it('empty → BLOCK with SYS_EXCEPTION', () => {
    expect(combineResults([])).toEqual({
      outcome: 'BLOCK',
      reasonCodes: ['SYS_EXCEPTION'],
      evidenceRefs: [],
    });
  });

  it('BLOCK wins over REVIEW_REQUIRED, which wins over PASS', () => {
    const review = { ...pass(), outcome: 'REVIEW_REQUIRED' as const };
    const block = {
      ...pass('exclusions'),
      outcome: 'BLOCK' as const,
      reasonCodes: ['EXC_EXCLUDED_INGREDIENT' as const],
    };
    expect(combineResults([pass(), review]).outcome).toBe('REVIEW_REQUIRED');
    expect(combineResults([pass(), review, block]).outcome).toBe('BLOCK');
    expect(combineResults([pass(), pass('allergens')]).outcome).toBe('PASS');
  });

  it('an unknown outcome, check ID or reason code is treated as BLOCK', () => {
    expect(combineResults([{ ...pass(), outcome: 'MAYBE' as never }]).outcome).toBe('BLOCK');
    expect(combineResults([{ ...pass(), check: 'vibes' as never }]).outcome).toBe('BLOCK');
    expect(
      combineResults([{ ...pass(), outcome: 'BLOCK', reasonCodes: ['NOT_A_CODE' as never] }])
        .reasonCodes,
    ).toEqual(['SYS_EXCEPTION']);
  });

  it('a PASS that carries reason codes is contradictory and blocks', () => {
    expect(combineResults([{ ...pass(), reasonCodes: ['ALG_PRESENT'] }]).outcome).toBe('BLOCK');
  });
});

describe('canonicalJson', () => {
  it('sorts keys at every level and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: undefined, x: 0 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,{"x":0,"z":1}]},"b":1}',
    );
  });

  it('rejects non-finite numbers and unsupported types', () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow();
    expect(() => canonicalJson({ a: () => 1 })).toThrow();
  });
});

function planInput(overrides: Partial<PlanValidationInput> = {}): PlanValidationInput {
  return {
    householdId: 'hh-synthetic',
    householdSafetyRevision: 3,
    householdMemberIds: ['m-a', 'm-b'],
    diners: [diner('m-a'), diner('m-b')],
    meals: [
      {
        recipeVersionId: 'rv:hummus-bowl@1',
        ingredientVersionIds: [C.hummus, I.rice],
        dinerIds: ['m-a', 'm-b'],
        portions: [
          { dinerId: 'm-a', batchFraction: 0.5 },
          { dinerId: 'm-b', batchFraction: 0.5 },
        ],
      },
    ],
    catalog,
    evidence,
    ontology,
    rules: { rules: { 'R-FIXTURE': { version: '1', status: 'approved' } } },
    requiredRules: ['R-FIXTURE'],
    policy: {
      version: 'policy-fixture-1',
      supportedAgeBands: [],
      reconfirmationIntervalDays: null,
      ruleStatuses: {},
      graphLimits: DEFAULT_GRAPH_LIMITS,
    },
    killSwitches: { readable: true, active: [] },
    lastDinerSetOrRestrictionChangeAt: null,
    actingAdultConsentsCurrent: true,
    mode: 'non_production',
    now: '2026-12-10T12:00:00.000Z',
    ...overrides,
  };
}

const codesOf = (r: ReturnType<typeof validatePlan>, check: string) =>
  r.checks.filter((c) => c.check === check).flatMap((c) => c.reasonCodes);

describe('validatePlan', () => {
  it('T-SAF-033 the result carries outcome, reason codes, refs, policy version and digest', () => {
    const r = validatePlan(planInput());
    expect(r.policyVersion).toBe('policy-fixture-1');
    expect(r.inputDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(r.evaluatedAt).toBe('2026-12-10T12:00:00.000Z');
    expect(r.engineVersion).toMatch(/^safety-engine@/);
  });

  it('an eligible household passes every built check but the plan still blocks on checks built in Milestone 3', () => {
    const r = validatePlan(planInput());
    for (const check of ['eligibility', 'graph', 'exclusions', 'allergens', 'rule_status']) {
      expect(r.checks.filter((c) => c.check === check).every((c) => c.outcome === 'PASS')).toBe(
        true,
      );
    }
    expect(r.outcome).toBe('BLOCK');
    for (const [check, code] of PENDING_CHECKS) expect(codesOf(r, check)).toContain(code);
  });

  it('T-SAF-009 an unknown dressing blocks even for an eligible household', () => {
    const r = validatePlan(
      planInput({
        meals: [
          {
            recipeVersionId: 'rv:salad@1',
            ingredientVersionIds: [I.rice, C.genericDressing],
            dinerIds: ['m-a'],
            portions: [],
          },
        ],
      }),
    );
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toContain('GRAPH_COMPOSITION_UNKNOWN');
  });

  it('T-SAF-001 an allergic diner is blocked at eligibility and by the allergen check', () => {
    const r = validatePlan(
      planInput({
        diners: [
          diner('m-a', { allergyStatus: 'KNOWN', allergenIds: ['walnut'] } as never),
          diner('m-b'),
        ],
        meals: [
          {
            recipeVersionId: 'rv:pesto@1',
            ingredientVersionIds: [C.walnutPesto, I.pasta],
            dinerIds: ['m-a', 'm-b'],
            portions: [],
          },
        ],
      }),
    );
    expect(r.outcome).toBe('BLOCK');
    expect(codesOf(r, 'eligibility')).toContain('ELIG_ALLERGY_KNOWN');
    expect(codesOf(r, 'allergens')).toContain('ALG_PRESENT');
  });

  it('T-SAF-047 an excluded ingredient blocks', () => {
    const r = validatePlan(
      planInput({
        diners: [
          diner('m-a', {
            exclusions: [{ label: 'no mushrooms', canonicalIds: ['ing:mushroom'], categories: [] }],
          } as never),
          diner('m-b'),
        ],
        meals: [
          {
            recipeVersionId: 'rv:risotto@1',
            ingredientVersionIds: [C.mushroomRisotto],
            dinerIds: ['m-a'],
            portions: [],
          },
        ],
      }),
    );
    expect(codesOf(r, 'exclusions')).toEqual(['EXC_EXCLUDED_INGREDIENT']);
  });

  it('a meal diner who is not a household diner blocks', () => {
    const r = validatePlan(
      planInput({
        meals: [
          {
            recipeVersionId: 'rv:x@1',
            ingredientVersionIds: [I.rice],
            dinerIds: ['m-a', 'stranger'],
            portions: [],
          },
        ],
      }),
    );
    expect(r.reasonCodes).toContain('ELIG_DINER_NOT_IN_HOUSEHOLD');
  });

  it('a plan with no meals blocks', () => {
    expect(validatePlan(planInput({ meals: [] })).outcome).toBe('BLOCK');
  });

  it('T-SAF-037 an unreadable kill-switch state blocks', () => {
    const r = validatePlan(planInput({ killSwitches: { readable: false } }));
    expect(r.reasonCodes).toContain('SYS_KILL_SWITCH_ACTIVE');
  });

  it('T-SAF-024 malformed input yields BLOCK with SYS_EXCEPTION, never a throw', () => {
    const r = validatePlan(planInput({ catalog: null as never }));
    expect(r.outcome).toBe('BLOCK');
    expect(validatePlan(null as never).outcome).toBe('BLOCK');
    expect(validatePlan(planInput({ now: Number.NaN as never })).reasonCodes).toContain(
      'SYS_EXCEPTION',
    );
    const nanPortion = planInput();
    const meal = {
      ...nanPortion.meals[0]!,
      portions: [{ dinerId: 'm-a', batchFraction: Number.NaN }],
    };
    expect(validatePlan({ ...nanPortion, meals: [meal] }).reasonCodes).toEqual(['SYS_EXCEPTION']);
  });
});

describe('computeInputDigest (T-SAF-033)', () => {
  const base = planInput();
  const digest = computeInputDigest(base);

  it('is deterministic and independent of key and diner order', () => {
    expect(computeInputDigest(planInput())).toBe(digest);
    expect(computeInputDigest({ ...base, diners: [...base.diners].reverse() })).toBe(digest);
    expect(computeInputDigest({ ...base, evidence: [...base.evidence].reverse() })).toBe(digest);
  });

  it('changes when any bound input changes', () => {
    const variants: Partial<PlanValidationInput>[] = [
      { householdId: 'hh-other' },
      { householdSafetyRevision: 4 },
      { householdMemberIds: ['m-a', 'm-b', 'm-c'] },
      { diners: [diner('m-a', { profileVersion: 'm-a-v2' } as never), diner('m-b')] },
      { meals: [{ ...base.meals[0]!, recipeVersionId: 'rv:hummus-bowl@2' }] },
      {
        meals: [
          {
            ...base.meals[0]!,
            portions: [
              { dinerId: 'm-a', batchFraction: 0.6 },
              { dinerId: 'm-b', batchFraction: 0.4 },
            ],
          },
        ],
      },
      { evidence: base.evidence.slice(1) },
      {
        catalog: {
          versions: { ...catalog.versions, [I.rice]: { ...catalog.versions[I.rice]!, version: 2 } },
        },
      },
      { rules: { rules: { 'R-FIXTURE': { version: '2', status: 'approved' } } } },
      { policy: { ...base.policy, version: 'policy-fixture-2' } },
      { policy: { ...base.policy, graphLimits: { maxDepth: 5, maxNodes: 2000 } } },
      { killSwitches: { readable: true, active: ['meal_recommendation'] } },
      { mode: 'production' },
    ];
    const seen = new Set([digest]);
    for (const v of variants) {
      const d = computeInputDigest({ ...base, ...v });
      expect(seen.has(d)).toBe(false);
      seen.add(d);
    }
  });
});
