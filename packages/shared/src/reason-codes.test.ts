import { describe, expect, it } from 'vitest';
import { REASON_CODES, isReasonCode } from './reason-codes';

describe('reason-code catalogue', () => {
  it('matches the 71 codes in SAFETY_ENGINE.md §12', () => {
    expect(REASON_CODES).toHaveLength(71);
  });

  it('has no duplicates', () => {
    expect(new Set(REASON_CODES).size).toBe(REASON_CODES.length);
  });

  it('recognises catalogue codes only', () => {
    expect(isReasonCode('ELIG_ALLERGY_UNKNOWN')).toBe(true);
    expect(isReasonCode('ELIG_ALLERGY_OK')).toBe(false);
  });
});
