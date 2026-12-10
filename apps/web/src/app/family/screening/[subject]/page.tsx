import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  getCurrentUser,
  getHouseholdSafetyView,
  getScreeningDetail,
  withUserTransaction,
  type ScreeningDetail,
} from '@familylife/database';
import { AMBIGUOUS_DECLARATIONS, US_MAJOR_ALLERGENS } from '@familylife/shared';
import { z } from 'zod';
import { saveScreeningAction } from '@/server/actions';
import { getDb } from '@/server/db';
import { SCREENING_ERROR_TEXT, type ScreeningFormError } from '@/server/screening-form';
import { getSessionIdentity } from '@/server/session';

const STATUS_OPTIONS = [
  { value: 'NONE_REPORTED', label: 'No known or suspected food allergies' },
  { value: 'KNOWN', label: 'Yes, a known food allergy' },
  {
    value: 'SUSPECTED',
    label: 'Possibly — a suspected allergy, or reactions we are not sure about',
  },
  { value: 'UNKNOWN', label: 'I don’t know' },
] as const;

const MEDICAL_OPTIONS = [
  { value: 'INTOLERANCE', label: 'A food intolerance (for example lactose intolerance)' },
  { value: 'CELIAC', label: 'Celiac disease' },
  { value: 'OTHER_MEDICAL', label: 'Another diet advised by a doctor or dietitian' },
] as const;

export default async function ScreeningPage({
  params,
  searchParams,
}: {
  params: Promise<{ subject: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { subject } = await params;
  const query = await searchParams;
  if (!z.union([z.literal('me'), z.uuid()]).safeParse(subject).success) notFound();
  const identity = await getSessionIdentity();
  if (!identity) redirect('/sign-in');

  const loaded = await withUserTransaction(getDb(), { sub: identity.sub }, async (tx) => {
    const me = await getCurrentUser(tx);
    if (!me?.membership) return null;
    if (subject === 'me') {
      const detail = await getScreeningDetail(tx, {
        kind: 'adult',
        membershipId: me.membership.membershipId,
      });
      return { name: 'you', isSelf: true, detail };
    }
    const diners = await getHouseholdSafetyView(tx, me.membership.householdId);
    const child = diners.find((d) => d.subjectKind === 'dependent' && d.subjectId === subject);
    if (!child || !child.guardianIds.includes(me.membership.membershipId)) return null;
    const detail = await getScreeningDetail(tx, { kind: 'dependent', dependentId: subject });
    return { name: child.displayName, isSelf: false, detail };
  });
  if (!loaded) notFound();

  const d: ScreeningDetail | null = loaded.detail;
  const errorKey = typeof query['error'] === 'string' ? query['error'] : null;
  const error = errorKey
    ? (SCREENING_ERROR_TEXT[errorKey as ScreeningFormError] ??
      'That could not be saved. Please try again.')
    : null;
  const who = loaded.isSelf ? 'you' : loaded.name;

  return (
    <section aria-labelledby="page-title">
      <p>
        <Link href="/family">← Family</Link>
      </p>
      <h1 id="page-title">Safety questions {loaded.isSelf ? 'for you' : `for ${loaded.name}`}</h1>
      <p className="muted">
        These answers decide whether automatic meal planning can be used. If there is any food
        allergy, a suspected one, or a medically advised diet, it stays off for the whole household.
        {loaded.isSelf
          ? ' Only you can see or change your answers.'
          : ' Only this child’s guardians can see or change these answers.'}
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <form action={saveScreeningAction} className="stack">
        <input type="hidden" name="subject" value={subject} />

        <fieldset>
          <legend>Food allergies for {who}</legend>
          {STATUS_OPTIONS.map((o) => (
            <label key={o.value} className="check">
              <input
                type="radio"
                name="allergyStatus"
                value={o.value}
                required
                defaultChecked={d?.allergyStatus === o.value}
              />
              {o.label}
            </label>
          ))}
        </fieldset>

        <fieldset>
          <legend>If there is an allergy, which foods?</legend>
          {US_MAJOR_ALLERGENS.map((a) => (
            <label key={a.id} className="check">
              <input
                type="checkbox"
                name="allergen"
                value={a.id}
                defaultChecked={d?.allergenIds.includes(a.id)}
              />
              {a.label}
            </label>
          ))}
          {AMBIGUOUS_DECLARATIONS.map((a) => (
            <label key={a.id} className="check">
              <input
                type="checkbox"
                name="ambiguous"
                value={a.id}
                defaultChecked={d?.ambiguousDeclarations.includes(a.id)}
              />
              {a.label}
            </label>
          ))}
          <label>
            Other foods (separate with commas)
            <input
              name="custom"
              maxLength={250}
              autoComplete="off"
              defaultValue={d?.customAllergens.join(', ') ?? ''}
            />
          </label>
        </fieldset>

        <fieldset>
          <legend>Medically advised diets</legend>
          <p className="muted small">
            Tick any that apply. We only record the type, never a diagnosis or medical history.
          </p>
          {MEDICAL_OPTIONS.map((o) => (
            <label key={o.value} className="check">
              <input
                type="checkbox"
                name="medical"
                value={o.value}
                defaultChecked={d?.medicalRestrictions.includes(o.value)}
              />
              {o.label}
            </label>
          ))}
        </fieldset>

        <label className="check">
          <input type="checkbox" name="confirm" value="yes" required />I confirm these answers are
          accurate for {who}
        </label>
        <button type="submit">Save answers</button>
      </form>
    </section>
  );
}
