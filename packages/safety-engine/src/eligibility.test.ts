import { describe, expect, it } from 'vitest';
import {
  DEFICIT_REQUIRED_RULES,
  evaluateEligibility,
  type EligibilityInput,
  type RuleStatus,
} from './eligibility';

// All data below is synthetic. Policy values (age bands, interval) are labelled
// test fixtures, not clinical values (AS-23).
const NOW = '2026-12-09T12:00:00Z';
const HH = 'hh-synthetic-1';

type DinerOverrides = Record<string, unknown>;

function adult(id: string, overrides: DinerOverrides = {}): Record<string, unknown> {
  return {
    kind: 'adult',
    memberId: id,
    householdId: HH,
    profileVersion: `${id}-v1`,
    screening: {
      completed: true,
      confirmedBy: id,
      confirmedAt: '2026-12-01T09:00:00Z',
      conflicting: false,
    },
    allergyStatus: 'NONE_REPORTED',
    allergenIds: [],
    customAllergens: [],
    ambiguousDeclarations: [],
    medicalRestrictions: [],
    exclusions: [],
    ...overrides,
  };
}

function child(
  id: string,
  guardian: string,
  overrides: DinerOverrides = {},
): Record<string, unknown> {
  return {
    ...adult(id),
    kind: 'dependent',
    ageBand: '4-8',
    guardianIds: [guardian],
    screening: {
      completed: true,
      confirmedBy: guardian,
      confirmedAt: '2026-12-01T09:00:00Z',
      conflicting: false,
    },
    ...overrides,
  };
}

function input(overrides: Partial<EligibilityInput> = {}): EligibilityInput {
  return {
    householdId: HH,
    householdMemberIds: ['a1', 'a2', 'c1', 'c2'],
    diners: [adult('a1'), adult('a2'), child('c1', 'a1'), child('c2', 'a2')],
    feature: 'meal_recommendation',
    lastDinerSetOrRestrictionChangeAt: '2026-11-30T00:00:00Z',
    actingAdultConsentsCurrent: true,
    policy: {
      version: 'policy-test-1',
      supportedAgeBands: ['4-8', '9-13'],
      reconfirmationIntervalDays: null,
      ruleStatuses: {},
    },
    killSwitches: { readable: true, active: [] },
    mode: 'non_production',
    now: NOW,
    ...overrides,
  };
}

describe('evaluateEligibility — T-SAF-030 allergy status table', () => {
  it('passes only when every diner is NONE_REPORTED with complete, current screening', () => {
    const r = evaluateEligibility(input());
    expect(r.outcome).toBe('PASS');
    expect(r.reasonCodes).toEqual([]);
  });

  it.each([
    ['UNKNOWN', 'ELIG_ALLERGY_UNKNOWN'],
    ['KNOWN', 'ELIG_ALLERGY_KNOWN'],
    ['SUSPECTED', 'ELIG_ALLERGY_SUSPECTED'],
  ] as const)('%s on any single diner blocks the whole household with %s', (status, code) => {
    for (const target of ['a1', 'a2', 'c1', 'c2']) {
      const diners = [adult('a1'), adult('a2'), child('c1', 'a1'), child('c2', 'a2')].map((d) =>
        d['memberId'] === target ? { ...d, allergyStatus: status } : d,
      );
      const r = evaluateEligibility(input({ diners }));
      expect(r.outcome).toBe('BLOCK');
      expect(r.perDiner[target]).toContain(code);
    }
  });

  it('a missing allergy status is malformed and blocks (no default)', () => {
    const { allergyStatus: _omit, ...noStatus } = adult('a1');
    const r = evaluateEligibility(input({ diners: [noStatus] }));
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toContain('SYS_EXCEPTION');
  });

  it('recorded allergens block even when the status field says NONE_REPORTED (E11)', () => {
    for (const extra of [{ allergenIds: ['sesame'] }, { customAllergens: ['lupin'] }]) {
      const r = evaluateEligibility(input({ diners: [adult('a1', extra)] }));
      expect(r.outcome).toBe('BLOCK');
      expect(r.reasonCodes).toContain('ELIG_ALLERGY_KNOWN');
    }
  });

  it('an ambiguous "nut allergy" declaration blocks and is not mapped to specific nuts', () => {
    const r = evaluateEligibility(
      input({ diners: [adult('a1', { ambiguousDeclarations: ['nut allergy'] })] }),
    );
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toEqual(['ELIG_ALLERGY_AMBIGUOUS_DECLARATION']);
  });

  it('applies to every automation surface, including delivery', () => {
    for (const feature of [
      'meal_recommendation',
      'ai_suggestion',
      'grocery_substitution',
      'delivery',
    ] as const) {
      const r = evaluateEligibility(
        input({ feature, diners: [adult('a1', { allergyStatus: 'SUSPECTED' })] }),
      );
      expect(r.outcome).toBe('BLOCK');
    }
  });
});

describe('evaluateEligibility — T-SAF-031 screening state', () => {
  it('blocks an empty diner set', () => {
    const r = evaluateEligibility(input({ diners: [] }));
    expect(r.reasonCodes).toEqual(['ELIG_DINER_SET_EMPTY']);
  });

  it('blocks missing or unfinished screening', () => {
    for (const screening of [
      null,
      { completed: false, confirmedBy: 'a1', confirmedAt: NOW, conflicting: false },
    ]) {
      const r = evaluateEligibility(input({ diners: [adult('a1', { screening })] }));
      expect(r.outcome).toBe('BLOCK');
      expect(r.reasonCodes).toContain('ELIG_SCREENING_INCOMPLETE');
    }
  });

  it("blocks an adult's screening confirmed by someone else", () => {
    const screening = {
      completed: true,
      confirmedBy: 'a2',
      confirmedAt: '2026-12-01T09:00:00Z',
      conflicting: false,
    };
    const r = evaluateEligibility(input({ diners: [adult('a1', { screening })] }));
    expect(r.reasonCodes).toContain('ELIG_SCREENING_INCOMPLETE');
  });

  it("blocks a dependent's screening confirmed by a non-guardian", () => {
    const screening = {
      completed: true,
      confirmedBy: 'a2',
      confirmedAt: '2026-12-01T09:00:00Z',
      conflicting: false,
    };
    const r = evaluateEligibility(input({ diners: [child('c1', 'a1', { screening })] }));
    expect(r.perDiner['c1']).toContain('ELIG_SCREENING_INCOMPLETE');
  });

  it('blocks conflicting answers', () => {
    const screening = {
      completed: true,
      confirmedBy: 'a1',
      confirmedAt: '2026-12-01T09:00:00Z',
      conflicting: true,
    };
    const r = evaluateEligibility(input({ diners: [adult('a1', { screening })] }));
    expect(r.reasonCodes).toEqual(['ELIG_SCREENING_CONFLICT']);
  });

  it('blocks screening confirmed before the last diner-set or restriction change', () => {
    const r = evaluateEligibility(
      input({ lastDinerSetOrRestrictionChangeAt: '2026-12-05T00:00:00Z' }),
    );
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toEqual(['ELIG_SCREENING_STALE']);
  });

  it('blocks screening older than the reconfirmation interval when one is set', () => {
    const r = evaluateEligibility(
      input({
        policy: { ...input().policy, reconfirmationIntervalDays: 7 },
      }),
    );
    expect(r.reasonCodes).toEqual(['ELIG_SCREENING_STALE']);
  });

  it('blocks screening dated in the future', () => {
    const screening = {
      completed: true,
      confirmedBy: 'a1',
      confirmedAt: '2027-01-01T00:00:00Z',
      conflicting: false,
    };
    const r = evaluateEligibility(input({ diners: [adult('a1', { screening })] }));
    expect(r.reasonCodes).toContain('ELIG_SCREENING_STALE');
  });
});

describe('evaluateEligibility — T-SAF-042 medical restrictions (AS-17)', () => {
  it.each(['INTOLERANCE', 'CELIAC', 'OTHER_MEDICAL'] as const)(
    '%s blocks automation and is not treated as an allergy or a preference',
    (kind) => {
      const r = evaluateEligibility(
        input({ diners: [adult('a1', { medicalRestrictions: [kind] })] }),
      );
      expect(r.reasonCodes).toEqual(['ELIG_MEDICAL_RESTRICTION_DECLARED']);
    },
  );

  it('a preference exclusion alone does not block', () => {
    const r = evaluateEligibility(
      input({ diners: [adult('a1', { exclusions: [{ label: 'mushrooms' }] })] }),
    );
    expect(r.outcome).toBe('PASS');
  });
});

describe('evaluateEligibility — household, policy and system conditions', () => {
  it('blocks a diner who is not in the household (E4)', () => {
    const r = evaluateEligibility(input({ diners: [adult('stranger')] }));
    expect(r.perDiner['stranger']).toContain('ELIG_DINER_NOT_IN_HOUSEHOLD');
  });

  it('blocks a diner whose profile belongs to another household', () => {
    const r = evaluateEligibility(input({ diners: [adult('a1', { householdId: 'hh-other' })] }));
    expect(r.reasonCodes).toContain('ELIG_DINER_NOT_IN_HOUSEHOLD');
  });

  it('blocks an unsupported dependent age band (E14)', () => {
    const r = evaluateEligibility(input({ diners: [child('c1', 'a1', { ageBand: '0-1' })] }));
    expect(r.reasonCodes).toEqual(['ELIG_AGE_BAND_UNSUPPORTED']);
  });

  it('blocks when the acting adult lacks current consents (E13)', () => {
    const r = evaluateEligibility(input({ actingAdultConsentsCurrent: false }));
    expect(r.reasonCodes).toEqual(['ELIG_CONSENT_MISSING']);
  });

  it('blocks when the kill switch covers the feature or cannot be read (E1)', () => {
    expect(
      evaluateEligibility(
        input({ killSwitches: { readable: true, active: ['meal_recommendation'] } }),
      ).reasonCodes,
    ).toEqual(['SYS_KILL_SWITCH_ACTIVE']);
    expect(evaluateEligibility(input({ killSwitches: { readable: false } })).reasonCodes).toEqual([
      'SYS_KILL_SWITCH_ACTIVE',
    ]);
  });

  it('blocks when the policy version is unknown (E2)', () => {
    const r = evaluateEligibility(input({ policy: { ...input().policy, version: null } }));
    expect(r.reasonCodes).toEqual(['SYS_POLICY_VERSION_UNKNOWN']);
  });

  it('fails closed on an invalid clock value or unknown feature', () => {
    expect(evaluateEligibility(input({ now: 'not-a-date' })).outcome).toBe('BLOCK');
    expect(
      evaluateEligibility(input({ feature: 'override' as unknown as 'delivery' })).outcome,
    ).toBe('BLOCK');
  });

  it('never throws, even on hostile input', () => {
    const hostile = {
      get diners(): never {
        throw new Error('boom');
      },
    } as unknown as EligibilityInput;
    const r = evaluateEligibility(hostile);
    expect(r.outcome).toBe('BLOCK');
    expect(r.reasonCodes).toEqual(['SYS_EXCEPTION']);
  });

  it('collects every failure rather than stopping at the first', () => {
    const r = evaluateEligibility(
      input({
        actingAdultConsentsCurrent: false,
        diners: [adult('a1', { allergyStatus: 'UNKNOWN', medicalRestrictions: ['CELIAC'] })],
      }),
    );
    expect(r.reasonCodes).toEqual([
      'ELIG_ALLERGY_UNKNOWN',
      'ELIG_CONSENT_MISSING',
      'ELIG_MEDICAL_RESTRICTION_DECLARED',
    ]);
  });
});

describe('evaluateEligibility — adult_deficit (D1–D4)', () => {
  const approved = Object.fromEntries(
    DEFICIT_REQUIRED_RULES.map((id) => [id, 'approved' as RuleStatus]),
  );
  const energy = (overrides: Record<string, unknown> = {}) => ({
    memberId: 'a1',
    deficitRequested: true,
    weightManagementConsent: 'given',
    exclusionScreening: {
      pregnancy: 'no',
      breastfeeding: 'no',
      eatingDisorderRisk: 'no',
      underweight: 'no',
      clinicalNutritionCondition: 'no',
      confirmedAt: '2026-12-01T09:00:00Z',
    },
    ...overrides,
  });
  const deficit = (o: Partial<EligibilityInput> = {}) =>
    input({
      feature: 'adult_deficit',
      adultEnergy: energy(),
      mode: 'production',
      policy: { ...input().policy, ruleStatuses: approved },
      ...o,
    });

  it('passes for an eligible, consenting adult when every required rule is approved', () => {
    expect(evaluateEligibility(deficit()).outcome).toBe('PASS');
  });

  it('blocks a deficit for a minor (D1)', () => {
    const r = evaluateEligibility(deficit({ adultEnergy: energy({ memberId: 'c1' }) }));
    expect(r.perDiner['c1']).toContain('PED_DEFICIT_REQUESTED');
  });

  it.each([
    'pregnancy',
    'breastfeeding',
    'eatingDisorderRisk',
    'underweight',
    'clinicalNutritionCondition',
  ])('blocks when %s is yes or unanswered (D2)', (item) => {
    for (const answer of ['yes', 'unanswered']) {
      const e = energy();
      const r = evaluateEligibility(
        deficit({
          adultEnergy: { ...e, exclusionScreening: { ...e.exclusionScreening, [item]: answer } },
        }),
      );
      expect(r.reasonCodes).toEqual(['EN_ADULT_EXCLUDED']);
    }
  });

  it('blocks in production while any required rule is not approved (D3)', () => {
    const r = evaluateEligibility(
      deficit({
        policy: { ...input().policy, ruleStatuses: { ...approved, 'R-MET-005': 'draft' } },
      }),
    );
    expect(r.reasonCodes).toEqual(['RULE_NOT_APPROVED']);
  });

  it('blocks when a required rule state is unknown, in any mode', () => {
    const r = evaluateEligibility(
      deficit({ mode: 'non_production', policy: { ...input().policy, ruleStatuses: {} } }),
    );
    expect(r.reasonCodes).toEqual(['RULE_STATE_UNKNOWN']);
  });

  it.each(['withdrawn', 'paused', 'missing'])('blocks when consent is %s (D4)', (consent) => {
    const r = evaluateEligibility(
      deficit({ adultEnergy: energy({ weightManagementConsent: consent }) }),
    );
    expect(r.reasonCodes).toEqual(['ELIG_CONSENT_MISSING']);
  });

  it('blocks when no energy profile is supplied', () => {
    const { adultEnergy: _omit, ...rest } = deficit();
    expect(evaluateEligibility(rest).outcome).toBe('BLOCK');
  });
});
