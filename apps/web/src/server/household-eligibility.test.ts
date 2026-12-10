/**
 * The Family page's gate wiring: database view rows → evaluateEligibility → what the viewer sees.
 * Covers T-SAF-030/031 at the integration seam and the per-diner privacy rule.
 */
import type { DinerSafetyRow } from '@familylife/database';
import { evaluateEligibility } from '@familylife/safety-engine';
import { describe, expect, it } from 'vitest';
import { buildEligibilityInput, summarizeForViewer } from './household-eligibility';

const HH = '00000000-0000-4000-8000-000000000001';
const ALEX = '00000000-0000-4000-8000-0000000000a1';
const BLAIR = '00000000-0000-4000-8000-0000000000b1';
const KID = '00000000-0000-4000-8000-0000000000c1';
const NOW = new Date('2026-12-10T12:00:00Z');
const EARLIER = new Date('2026-12-10T09:00:00Z');
const SETUP = new Date('2026-12-10T08:00:00Z');

function adult(
  id: string,
  screening: Partial<NonNullable<DinerSafetyRow['screening']>> | null,
): DinerSafetyRow {
  return {
    subjectKind: 'adult',
    subjectId: id,
    displayName: id === ALEX ? 'Alex' : 'Blair',
    ageBand: null,
    guardianIds: [],
    screening:
      screening === null
        ? null
        : {
            id: `s-${id}`,
            completed: true,
            conflicting: false,
            allergyStatus: 'NONE_REPORTED',
            allergenIds: [],
            customAllergens: [],
            ambiguousDeclarations: [],
            hasMedicalRestriction: false,
            confirmedBy: id,
            confirmedAt: EARLIER,
            ...screening,
          },
  };
}

function evaluate(diners: DinerSafetyRow[], consent = true, lastChange: Date | null = SETUP) {
  return evaluateEligibility(
    buildEligibilityInput({
      householdId: HH,
      diners,
      lastChange,
      actingAdultConsentsCurrent: consent,
      mode: 'non_production',
      now: NOW,
    }),
  );
}

describe('household eligibility wiring', () => {
  it('passes for screened adults with no allergies and an acknowledged notice', () => {
    const result = evaluate([adult(ALEX, {}), adult(BLAIR, {})]);
    expect(result.outcome).toBe('PASS');
  });

  it('blocks when a diner has not answered, and treats them as allergy UNKNOWN', () => {
    const result = evaluate([adult(ALEX, {}), adult(BLAIR, null)]);
    expect(result.outcome).toBe('BLOCK');
    expect(result.perDiner[BLAIR]).toEqual(['ELIG_ALLERGY_UNKNOWN', 'ELIG_SCREENING_INCOMPLETE']);
  });

  it('blocks a household with any allergy even when nothing else is wrong (T-SAF-031)', () => {
    const result = evaluate([adult(ALEX, { allergyStatus: 'KNOWN', allergenIds: ['sesame'] })]);
    expect(result.reasonCodes).toContain('ELIG_ALLERGY_KNOWN');
  });

  it('blocks on a withheld medical restriction', () => {
    const result = evaluate([adult(ALEX, { hasMedicalRestriction: true })]);
    expect(result.reasonCodes).toEqual(['ELIG_MEDICAL_RESTRICTION_DECLARED']);
  });

  it('blocks when the acting adult has not acknowledged the notice', () => {
    expect(evaluate([adult(ALEX, {})], false).reasonCodes).toEqual(['ELIG_CONSENT_MISSING']);
  });

  it('requires reconfirmation after a household change', () => {
    const result = evaluate([adult(ALEX, {})], true, new Date('2026-12-10T10:00:00Z'));
    expect(result.reasonCodes).toEqual(['ELIG_SCREENING_STALE']);
  });

  it('blocks children until a pediatric review approves an age band (AS-19)', () => {
    const kid: DinerSafetyRow = {
      ...adult(KID, { confirmedBy: ALEX }),
      subjectKind: 'dependent',
      displayName: 'Kid',
      ageBand: '4-8',
      guardianIds: [ALEX],
    };
    const result = evaluate([adult(ALEX, {}), kid]);
    expect(result.perDiner[KID]).toEqual(['ELIG_AGE_BAND_UNSUPPORTED']);
  });

  it('fails closed when a dependent has no guardian on record', () => {
    const orphan: DinerSafetyRow = {
      ...adult(KID, {}),
      subjectKind: 'dependent',
      ageBand: '4-8',
      guardianIds: [],
    };
    expect(evaluate([adult(ALEX, {}), orphan]).reasonCodes).toEqual(['SYS_EXCEPTION']);
  });

  it('shows per-diner reasons only to that adult or the child’s guardian', () => {
    const kid: DinerSafetyRow = {
      ...adult(KID, null),
      subjectKind: 'dependent',
      displayName: 'Kid',
      ageBand: '4-8',
      guardianIds: [ALEX],
    };
    const diners = [adult(ALEX, {}), adult(BLAIR, { allergyStatus: 'KNOWN' }), kid];
    const summary = summarizeForViewer(evaluate(diners), diners, ALEX);
    expect(summary.outcome).toBe('BLOCK');
    expect(Object.keys(summary.visibleDinerReasons).sort()).toEqual([ALEX, KID].sort());
    expect(summary.privateDinerBlocks).toEqual({ [BLAIR]: true });
    expect(JSON.stringify(summary)).not.toMatch(/allergy was reported/);
    expect(summary.householdReasons).toEqual([]);
  });
});
