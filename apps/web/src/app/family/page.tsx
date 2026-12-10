import Link from 'next/link';
import { AgeBand } from '@familylife/shared';
import {
  acceptInvitationAction,
  acknowledgeNoticeAction,
  addChildAction,
  createHouseholdAction,
  removeChildAction,
  removeMemberAction,
  revokeInvitationAction,
} from '@/server/actions';
import { loadFamily, needsReconfirming } from '@/server/family';
import { getSessionIdentity } from '@/server/session';
import { DemoNotice } from '@/components/DemoNotice';
import { InviteCreator } from '@/components/InviteCreator';

const ERRORS: Record<string, string> = {
  invitation_invalid:
    'That invitation code did not work. It may be mistyped, used, cancelled or expired.',
  sole_guardian:
    'This adult is the only guardian of a child. Remove the child or add another guardian first.',
  household_form: 'Please give the household a name and acknowledge the notice.',
  already_in_household: 'You already belong to a household.',
  child_form: 'Please give the child a nickname and choose an age range.',
  notice_required: 'Please acknowledge the notice to continue.',
  save_failed: 'That could not be saved. Please try again.',
};

const AGE_LABELS: Record<string, string> = {
  '0-1': 'Under 1',
  '1-3': '1 to 3 years',
  '4-8': '4 to 8 years',
  '9-13': '9 to 13 years',
  '14-17': '14 to 17 years',
};

export default async function FamilyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const errorKey = typeof params['error'] === 'string' ? params['error'] : null;
  const error = errorKey ? (ERRORS[errorKey] ?? ERRORS['save_failed']) : null;
  const identity = await getSessionIdentity();

  if (!identity) {
    return (
      <section aria-labelledby="page-title">
        <h1 id="page-title">Family</h1>
        <p>Sign in to set up your household, add your children and answer the safety questions.</p>
        <p>
          <Link className="button" href="/sign-in">
            Sign in
          </Link>
        </p>
      </section>
    );
  }

  const view = await loadFamily(identity);

  if (view.kind === 'no-household') {
    return (
      <section aria-labelledby="page-title">
        <h1 id="page-title">Family</h1>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <h2>Set up your household</h2>
        <form action={createHouseholdAction} className="stack">
          <label>
            Household name
            <input name="name" required maxLength={80} placeholder="For example, The Demo Family" />
          </label>
          <DemoNotice />
          <label className="check">
            <input type="checkbox" name="acknowledge" value="yes" required />I have read this notice
          </label>
          <button type="submit">Create household</button>
        </form>

        <h2>Or join a household</h2>
        <form action={acceptInvitationAction} className="stack">
          <label>
            Invitation code
            <input
              name="code"
              required
              maxLength={64}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
            />
          </label>
          <button type="submit" className="secondary">
            Join household
          </button>
        </form>
      </section>
    );
  }

  const adults = view.diners.filter((d) => d.subjectKind === 'adult');
  const children = view.diners.filter((d) => d.subjectKind === 'dependent');
  const { eligibility } = view;
  const passed = eligibility.outcome === 'PASS';

  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">Family</h1>
      <p className="muted">{view.householdName}</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {params['saved'] === '1' && (
        <p role="status" className="success">
          Answers saved.
        </p>
      )}

      <section aria-labelledby="eligibility-title" className={`card ${passed ? 'ok' : 'blocked'}`}>
        <h2 id="eligibility-title">Automatic meal planning</h2>
        {passed ? (
          <p data-testid="eligibility-outcome">
            Your household meets the conditions to try automatic meal suggestions once they are
            available. This does not mean any food is safe to eat: always check labels and how food
            is prepared.
          </p>
        ) : (
          <>
            <p data-testid="eligibility-outcome">
              Automatic meal planning is off for your household. You can still organise meals and
              lists yourself.
            </p>
            {eligibility.householdReasons.length > 0 && (
              <ul>
                {eligibility.householdReasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {!view.noticeAcknowledged && (
        <section aria-labelledby="notice-title" className="card">
          <h2 id="notice-title">Please read the demo notice</h2>
          <form action={acknowledgeNoticeAction} className="stack">
            <DemoNotice />
            <label className="check">
              <input type="checkbox" name="acknowledge" value="yes" required />I have read this
              notice
            </label>
            <button type="submit">Acknowledge</button>
          </form>
        </section>
      )}

      <h2>Adults</h2>
      <ul className="people">
        {adults.map((adult) => {
          const isMe = adult.subjectId === view.membershipId;
          const reasons = eligibility.visibleDinerReasons[adult.subjectId];
          return (
            <li key={adult.subjectId} data-testid="person">
              <div>
                <strong>
                  {adult.displayName}
                  {isMe ? ' (you)' : ''}
                </strong>
                <ScreeningStatus
                  answered={adult.screening !== null}
                  stale={needsReconfirming(adult, view.lastChange)}
                />
                {isMe && reasons && reasons.length > 0 && <ReasonList reasons={reasons} />}
                {!isMe && eligibility.privateDinerBlocks[adult.subjectId] && (
                  <p className="muted small">
                    Their answers keep automatic planning off. Only they can see or change them.
                  </p>
                )}
              </div>
              {isMe && (
                <Link className="button secondary" href="/family/screening/me">
                  {adult.screening ? 'Review my answers' : 'Answer safety questions'}
                </Link>
              )}
              {!isMe && view.role === 'owner' && (
                <RemoveButton
                  action={removeMemberAction}
                  field="membershipId"
                  id={adult.subjectId}
                  label={`Remove ${adult.displayName}`}
                  warning="They will lose access to this household. Everyone else will need to confirm their safety answers again."
                />
              )}
            </li>
          );
        })}
      </ul>

      {view.role === 'owner' ? (
        <details className="card">
          <summary>Invite another adult</summary>
          <p className="muted small">
            They sign in, choose “Join a household” and enter the code. They will answer their own
            safety questions; you will not see their answers.
          </p>
          <InviteCreator />
          {view.openInvitations.length > 0 && (
            <>
              <h3 className="small">Open invitations</h3>
              <ul className="people">
                {view.openInvitations.map((inv) => (
                  <li key={inv.id}>
                    <span className="small">
                      Expires{' '}
                      {inv.expiresAt.toLocaleString('en-US', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                    <form action={revokeInvitationAction}>
                      <input type="hidden" name="invitationId" value={inv.id} />
                      <button type="submit" className="link">
                        Cancel invitation
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      ) : (
        <p className="muted small">Only the household owner can invite adults.</p>
      )}

      <h2>Children</h2>
      {children.length === 0 && <p className="muted">No children added.</p>}
      <ul className="people">
        {children.map((child) => {
          const guardian = child.guardianIds.includes(view.membershipId);
          const reasons = eligibility.visibleDinerReasons[child.subjectId];
          return (
            <li key={child.subjectId} data-testid="person">
              <div>
                <strong>{child.displayName}</strong>{' '}
                <span className="muted">{AGE_LABELS[child.ageBand ?? ''] ?? ''}</span>
                <ScreeningStatus
                  answered={child.screening !== null}
                  stale={needsReconfirming(child, view.lastChange)}
                />
                {guardian && reasons && reasons.length > 0 && <ReasonList reasons={reasons} />}
              </div>
              {guardian && (
                <Link className="button secondary" href={`/family/screening/${child.subjectId}`}>
                  {child.screening ? 'Review answers' : 'Answer safety questions'}
                </Link>
              )}
              <RemoveButton
                action={removeChildAction}
                field="dependentId"
                id={child.subjectId}
                label={`Remove ${child.displayName}`}
                warning="Their profile and safety answers will be deleted. Everyone will need to confirm their safety answers again."
              />
            </li>
          );
        })}
      </ul>

      <details className="card">
        <summary>Add a child</summary>
        <form action={addChildAction} className="stack">
          <label>
            Nickname
            <input name="nickname" required maxLength={40} autoComplete="off" />
          </label>
          <label>
            Age range
            <select name="ageBand" required defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              {AgeBand.options.map((band) => (
                <option key={band} value={band}>
                  {AGE_LABELS[band]}
                </option>
              ))}
            </select>
          </label>
          <p className="muted small">
            Children are managed by a parent. We store a nickname and age range only — no weight,
            calories or diet goals for children.
          </p>
          <button type="submit">Add child</button>
        </form>
      </details>
    </section>
  );
}

function ScreeningStatus({ answered, stale }: { answered: boolean; stale: boolean }) {
  const text = !answered
    ? 'Safety questions not answered'
    : stale
      ? 'Answers need confirming again'
      : 'Safety questions answered';
  return <p className="muted small">{text}</p>;
}

/** A two-step remove: the confirm button is inside a disclosure, so one tap never deletes. */
function RemoveButton({
  action,
  field,
  id,
  label,
  warning,
}: {
  action: (formData: FormData) => Promise<void>;
  field: string;
  id: string;
  label: string;
  warning: string;
}) {
  return (
    <details className="remove">
      <summary className="small">{label}</summary>
      <form action={action} className="stack">
        <input type="hidden" name={field} value={id} />
        <p className="small">{warning}</p>
        <button type="submit" className="danger">
          Yes, {label.charAt(0).toLowerCase() + label.slice(1)}
        </button>
      </form>
    </details>
  );
}

function ReasonList({ reasons }: { reasons: string[] }) {
  return (
    <ul className="reasons small">
      {reasons.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  );
}
