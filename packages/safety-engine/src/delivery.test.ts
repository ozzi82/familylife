import { describe, expect, it } from 'vitest';
import {
  killSwitchStateFor,
  publicationBlockedBy,
  recheckAtDelivery,
  type CurrentDeliveryState,
  type PublishedRecommendationRef,
} from './delivery';

const HH = 'hh-1';
const activeOf = (rows: Parameters<typeof killSwitchStateFor>[0]) => {
  const state = killSwitchStateFor(rows, HH);
  if (!state.readable) throw new Error('expected readable state');
  return state.active;
};
const rec: PublishedRecommendationRef = {
  id: 'rec-1',
  householdId: HH,
  status: 'current',
  householdSafetyRevision: 7,
  policyVersion: 'p1',
  ingredientVersionIds: ['iv-a', 'iv-b'],
};
const current: CurrentDeliveryState = {
  householdSafetyRevision: 7,
  currentPolicyVersion: 'p1',
  withdrawnIngredientVersionIds: [],
  eligibility: 'PASS',
  killSwitches: [],
};
const check = (
  c: Partial<CurrentDeliveryState> = {},
  r: Partial<PublishedRecommendationRef> = {},
  surface = 'screen' as const,
) =>
  recheckAtDelivery({ recommendation: { ...rec, ...r }, current: { ...current, ...c }, surface });

describe('killSwitchStateFor (T-SAF-037)', () => {
  it('unreadable state is unreadable', () => {
    expect(killSwitchStateFor(null, HH)).toEqual({ readable: false });
  });

  it('maps switches to features; household switches apply to their household only', () => {
    expect(
      killSwitchStateFor([{ switchId: 'KS-AI', householdId: null, active: true }], HH),
    ).toEqual({
      readable: true,
      active: ['ai_suggestion'],
    });
    expect(activeOf([{ switchId: 'KS-HOUSEHOLD', householdId: 'other', active: true }])).toEqual(
      [],
    );
    expect(activeOf([{ switchId: 'KS-HOUSEHOLD', householdId: HH, active: true }])).toHaveLength(5);
    expect(activeOf([{ switchId: 'KS-ALL', householdId: null, active: false }])).toEqual([]);
  });

  it('an unknown active switch blocks everything', () => {
    expect(activeOf([{ switchId: 'KS-NEW', householdId: null, active: true }])).toHaveLength(5);
    expect(
      publicationBlockedBy([{ switchId: 'KS-NEW', householdId: null, active: true }], HH),
    ).toBe(true);
  });

  it('publication is blocked by KS-ALL, KS-PUBLISH, its own KS-HOUSEHOLD and unreadable state', () => {
    expect(publicationBlockedBy(null, HH)).toBe(true);
    expect(publicationBlockedBy([], HH)).toBe(false);
    for (const switchId of ['KS-ALL', 'KS-PUBLISH']) {
      expect(publicationBlockedBy([{ switchId, householdId: null, active: true }], HH)).toBe(true);
    }
    expect(
      publicationBlockedBy([{ switchId: 'KS-HOUSEHOLD', householdId: HH, active: true }], HH),
    ).toBe(true);
    expect(
      publicationBlockedBy([{ switchId: 'KS-HOUSEHOLD', householdId: 'x', active: true }], HH),
    ).toBe(false);
    expect(publicationBlockedBy([{ switchId: 'KS-AI', householdId: null, active: true }], HH)).toBe(
      false,
    );
  });
});

describe('recheckAtDelivery (§8)', () => {
  it('delivers a current recommendation whose inputs are unchanged', () => {
    expect(check()).toEqual({ deliver: true, reasonCodes: [] });
  });

  it('T-SAF-035 a revoked ingredient version stops delivery', () => {
    expect(check({ withdrawnIngredientVersionIds: ['iv-b'] })).toEqual({
      deliver: false,
      reasonCodes: ['DLV_REVOKED'],
    });
  });

  it('invalidated and superseded recommendations are not delivered', () => {
    expect(check({}, { status: 'invalidated' }).reasonCodes).toEqual(['DLV_REVOKED']);
    expect(check({}, { status: 'superseded' }).reasonCodes).toEqual(['DLV_VERSION_SUPERSEDED']);
  });

  it('a profile or diner-set change, or failing eligibility, stops delivery', () => {
    expect(check({ householdSafetyRevision: 8 }).reasonCodes).toEqual(['DLV_ELIGIBILITY_CHANGED']);
    expect(check({ householdSafetyRevision: null }).reasonCodes).toEqual([
      'DLV_ELIGIBILITY_CHANGED',
    ]);
    expect(check({ eligibility: 'BLOCK' }).reasonCodes).toEqual(['DLV_ELIGIBILITY_CHANGED']);
  });

  it('a new or unknown policy version stops delivery', () => {
    expect(check({ currentPolicyVersion: 'p2' }).reasonCodes).toEqual(['DLV_VERSION_SUPERSEDED']);
    expect(check({ currentPolicyVersion: null }).reasonCodes).toEqual([
      'SYS_POLICY_VERSION_UNKNOWN',
    ]);
  });

  it('T-SAF-037 switches hold delivery; unreadable state holds everything', () => {
    expect(check({ killSwitches: null }).reasonCodes).toEqual(['SYS_KILL_SWITCH_ACTIVE']);
    expect(
      check({ killSwitches: [{ switchId: 'KS-ALL', householdId: null, active: true }] }).deliver,
    ).toBe(false);
    expect(
      check({ killSwitches: [{ switchId: 'KS-HOUSEHOLD', householdId: HH, active: true }] })
        .deliver,
    ).toBe(false);
    // KS-DELIVERY holds notifications and scheduled sends, not the screen.
    const ksDelivery = {
      killSwitches: [{ switchId: 'KS-DELIVERY', householdId: null, active: true }],
    };
    expect(check(ksDelivery).deliver).toBe(true);
    expect(
      recheckAtDelivery({
        recommendation: rec,
        current: { ...current, ...ksDelivery },
        surface: 'notification',
      }).deliver,
    ).toBe(false);
    const ksChat = {
      ...current,
      killSwitches: [{ switchId: 'KS-CHAT', householdId: null, active: true }],
    };
    expect(
      recheckAtDelivery({ recommendation: rec, current: ksChat, surface: 'chat' }).deliver,
    ).toBe(false);
    expect(
      recheckAtDelivery({ recommendation: rec, current: ksChat, surface: 'screen' }).deliver,
    ).toBe(true);
  });

  it('an unknown surface or malformed input never delivers', () => {
    expect(
      recheckAtDelivery({ recommendation: rec, current, surface: 'fax' as never }).deliver,
    ).toBe(false);
    expect(
      recheckAtDelivery({ recommendation: null as never, current, surface: 'screen' }),
    ).toEqual({
      deliver: false,
      reasonCodes: ['SYS_EXCEPTION'],
    });
  });
});
