import { localStubAllowed, readServerConfig } from '@/server/config';
import { signInAsDemo } from '@/server/actions';
import { DEMO_PEOPLE } from '@/server/local-session';

export default async function SignInPage() {
  const enabled = localStubAllowed(readServerConfig());
  return (
    <section aria-labelledby="page-title">
      <h1 id="page-title">Sign in</h1>
      {enabled ? (
        <>
          <p className="callout">
            Local development sign-in. Choose a made-up demo person; no password is needed. This
            only works on this computer and is switched off in any deployed version.
          </p>
          <form action={signInAsDemo} className="stack">
            {DEMO_PEOPLE.map((person) => (
              <button key={person.key} type="submit" name="person" value={person.key}>
                Continue as {person.name}
              </button>
            ))}
            <button type="submit" name="person" value="new" className="secondary">
              Start as a new demo person
            </button>
          </form>
        </>
      ) : (
        <p>Sign-in is not set up in this environment yet.</p>
      )}
    </section>
  );
}
