/**
 * Parses the safety screening form. Pure; all form values are untrusted.
 * Answers that contradict each other are kept and flagged as conflicting (rule E6),
 * never silently corrected.
 */
import {
  isAmbiguousDeclarationId,
  isUsMajorAllergenId,
  type AllergyStatus,
  type MedicalRestrictionKind,
} from '@familylife/shared';
import { z } from 'zod';

export interface FormLike {
  get(name: string): unknown;
  getAll(name: string): unknown[];
}

export interface ParsedScreening {
  completed: true;
  conflicting: boolean;
  allergyStatus: AllergyStatus;
  allergenIds: string[];
  customAllergens: string[];
  ambiguousDeclarations: string[];
  medicalRestrictions: MedicalRestrictionKind[];
}

export type ScreeningFormError =
  'status_required' | 'confirmation_required' | 'invalid_value' | 'custom_too_long';

const Status = z.enum(['UNKNOWN', 'NONE_REPORTED', 'KNOWN', 'SUSPECTED']);
const Medical = z.enum(['INTOLERANCE', 'CELIAC', 'OTHER_MEDICAL']);
const MAX_CUSTOM = 5;
const MAX_CUSTOM_LENGTH = 40;

const strings = (values: unknown[]) => values.filter((v): v is string => typeof v === 'string');

export function parseScreeningForm(
  form: FormLike,
): { ok: true; value: ParsedScreening } | { ok: false; error: ScreeningFormError } {
  const status = Status.safeParse(form.get('allergyStatus'));
  if (!status.success) return { ok: false, error: 'status_required' };
  if (form.get('confirm') !== 'yes') return { ok: false, error: 'confirmation_required' };

  const allergenIds = strings(form.getAll('allergen'));
  const ambiguous = strings(form.getAll('ambiguous'));
  const medical = strings(form.getAll('medical'));
  if (
    !allergenIds.every(isUsMajorAllergenId) ||
    !ambiguous.every(isAmbiguousDeclarationId) ||
    !medical.every((m) => Medical.safeParse(m).success)
  ) {
    return { ok: false, error: 'invalid_value' };
  }

  const customRaw = form.get('custom');
  const custom = (typeof customRaw === 'string' ? customRaw : '')
    .split(/[,\n]/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter((s) => s.length > 0);
  if (custom.length > MAX_CUSTOM || custom.some((c) => c.length > MAX_CUSTOM_LENGTH)) {
    return { ok: false, error: 'custom_too_long' };
  }

  const anyAllergy = allergenIds.length > 0 || ambiguous.length > 0 || custom.length > 0;
  return {
    ok: true,
    value: {
      completed: true,
      // "No allergies" alongside listed allergies is a contradiction (E6).
      conflicting: status.data === 'NONE_REPORTED' && anyAllergy,
      allergyStatus: status.data,
      allergenIds: [...new Set(allergenIds)].sort(),
      customAllergens: [...new Set(custom)].sort(),
      ambiguousDeclarations: [...new Set(ambiguous)].sort(),
      medicalRestrictions: [...new Set(medical as MedicalRestrictionKind[])].sort(),
    },
  };
}

export const SCREENING_ERROR_TEXT: Record<ScreeningFormError, string> = {
  status_required: 'Please choose one answer about food allergies.',
  confirmation_required: 'Please confirm the answers are accurate.',
  invalid_value: 'Something in the form was not recognised. Please try again.',
  custom_too_long: `List up to ${MAX_CUSTOM} other foods, each under ${MAX_CUSTOM_LENGTH} characters.`,
};
