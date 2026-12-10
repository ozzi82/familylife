import { describe, expect, it } from 'vitest';
import { parseScreeningForm } from './screening-form';

function form(entries: [string, string][]) {
  const fd = new FormData();
  for (const [k, v] of entries) fd.append(k, v);
  return fd;
}

describe('safety screening form', () => {
  it('accepts "no allergies" with confirmation', () => {
    const result = parseScreeningForm(
      form([
        ['allergyStatus', 'NONE_REPORTED'],
        ['confirm', 'yes'],
      ]),
    );
    expect(result).toEqual({
      ok: true,
      value: {
        completed: true,
        conflicting: false,
        allergyStatus: 'NONE_REPORTED',
        allergenIds: [],
        customAllergens: [],
        ambiguousDeclarations: [],
        medicalRestrictions: [],
      },
    });
  });

  it('requires a status and the confirmation box', () => {
    expect(parseScreeningForm(form([['confirm', 'yes']]))).toEqual({
      ok: false,
      error: 'status_required',
    });
    expect(parseScreeningForm(form([['allergyStatus', 'KNOWN']]))).toEqual({
      ok: false,
      error: 'confirmation_required',
    });
  });

  it('keeps specific, ambiguous and custom allergies separate, sorted and de-duplicated', () => {
    const result = parseScreeningForm(
      form([
        ['allergyStatus', 'KNOWN'],
        ['allergen', 'sesame'],
        ['allergen', 'peanut'],
        ['allergen', 'peanut'],
        ['ambiguous', 'nuts_unspecified'],
        ['custom', ' kiwi ,  mustard seed,,kiwi'],
        ['medical', 'CELIAC'],
        ['confirm', 'yes'],
      ]),
    );
    expect(result.ok && result.value).toMatchObject({
      conflicting: false,
      allergenIds: ['peanut', 'sesame'],
      ambiguousDeclarations: ['nuts_unspecified'],
      customAllergens: ['kiwi', 'mustard seed'],
      medicalRestrictions: ['CELIAC'],
    });
  });

  it('flags "no allergies" combined with listed allergies as conflicting instead of correcting it', () => {
    const result = parseScreeningForm(
      form([
        ['allergyStatus', 'NONE_REPORTED'],
        ['allergen', 'milk'],
        ['confirm', 'yes'],
      ]),
    );
    expect(result.ok && result.value).toMatchObject({
      allergyStatus: 'NONE_REPORTED',
      conflicting: true,
      allergenIds: ['milk'],
    });
  });

  it('rejects values outside the allowed lists (a general "nuts" is not a known allergen ID)', () => {
    for (const [name, value] of [
      ['allergen', 'nuts'],
      ['ambiguous', 'everything'],
      ['medical', 'DIABETES'],
      ['allergyStatus', 'NONE'],
    ] as const) {
      const entries: [string, string][] = [
        ['allergyStatus', 'KNOWN'],
        ['confirm', 'yes'],
      ];
      const result = parseScreeningForm(
        form(
          name === 'allergyStatus'
            ? [
                [name, value],
                ['confirm', 'yes'],
              ]
            : [...entries, [name, value]],
        ),
      );
      expect(result.ok).toBe(false);
    }
  });

  it('limits custom entries', () => {
    const many = Array.from({ length: 6 }, (_, i) => `food${i}`).join(',');
    expect(
      parseScreeningForm(
        form([
          ['allergyStatus', 'KNOWN'],
          ['custom', many],
          ['confirm', 'yes'],
        ]),
      ),
    ).toEqual({ ok: false, error: 'custom_too_long' });
    expect(
      parseScreeningForm(
        form([
          ['allergyStatus', 'KNOWN'],
          ['custom', 'x'.repeat(41)],
          ['confirm', 'yes'],
        ]),
      ),
    ).toEqual({ ok: false, error: 'custom_too_long' });
  });
});
