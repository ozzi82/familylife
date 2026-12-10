import Link from 'next/link';
import { signOut } from '@/server/actions';
import { getSessionIdentity } from '@/server/session';

export async function AccountBar() {
  const identity = await getSessionIdentity();
  return (
    <div className="account-bar">
      {identity ? (
        <form action={signOut}>
          <span>Signed in as {identity.name}</span>{' '}
          <button type="submit" className="link">
            Sign out
          </button>
        </form>
      ) : (
        <Link href="/sign-in">Sign in</Link>
      )}
    </div>
  );
}
