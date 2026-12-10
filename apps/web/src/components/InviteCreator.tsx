'use client';

import { useActionState } from 'react';
import { createInvitationAction } from '@/server/actions';
import type { InvitationState } from '@/server/invitation-state';

const INITIAL: InvitationState = { code: null, error: null };

/** Formats a 20-character code as four groups of five for reading aloud or typing. */
function formatCode(code: string): string {
  return code.match(/.{1,5}/g)?.join('-') ?? code;
}

export function InviteCreator() {
  const [state, action, pending] = useActionState(createInvitationAction, INITIAL);
  return (
    <form action={action} className="stack">
      {state.code && (
        <div className="callout" role="status">
          <p>Share this code with the other adult. It works once and expires in 3 days.</p>
          <p className="code" data-testid="invitation-code">
            {formatCode(state.code)}
          </p>
          <p className="muted small">It is shown only now. If it gets lost, create a new one.</p>
        </div>
      )}
      {state.error && (
        <p role="alert" className="error">
          {state.error}
        </p>
      )}
      <button type="submit" className="secondary" disabled={pending}>
        {pending ? 'Creating…' : 'Create an invitation code'}
      </button>
    </form>
  );
}
