import { onAuthStateChanged, type User } from 'firebase/auth';
import { claimsFrom, sessionExpired, type AccessClaims } from '../../shared/roles';
import { auth, getDb } from './firebase';
import { signOutAndWipe } from './auth';

export type SessionState =
  | { status: 'loading' }
  | { status: 'signed-out'; notice?: string }
  /** Signed in, but an Elder or Admin has not linked the account to a person yet. */
  | { status: 'unlinked'; user: User }
  | { status: 'ready'; user: User; access: AccessClaims };

export const session = $state<{ current: SessionState }>({ current: { status: 'loading' } });

let watchAccount: (() => void) | null = null;

async function readToken(user: User, force = false) {
  const token = await user.getIdTokenResult(force);
  const access = claimsFrom(token.claims);
  const authTimeSec = Date.parse(token.authTime) / 1000;
  if (access && sessionExpired(access.roles, authTimeSec, Date.now())) {
    await signOutAndWipe('Your session has ended. Please sign in again.');
    return;
  }
  session.current = access ? { status: 'ready', user, access } : { status: 'unlinked', user };
}

export function startSession() {
  // A sign-out always ends in a page reload; a marker left from an interrupted one must not stick.
  sessionStorage.removeItem('hmmi:wiping');
  onAuthStateChanged(auth, async (user) => {
    watchAccount?.();
    watchAccount = null;
    if (!user && sessionStorage.getItem('hmmi:wiping')) {
      session.current = { status: 'loading' };
      return;
    }
    if (!user) {
      // Nothing of a previous person's may remain, even a write that raced the sign-out wipe.
      for (const key of Object.keys(localStorage)) if (key.startsWith('hmmi:')) localStorage.removeItem(key);
      const notice = sessionStorage.getItem('hmmi:notice') ?? undefined;
      sessionStorage.removeItem('hmmi:notice');
      session.current = { status: 'signed-out', notice };
      return;
    }
    await readToken(user);
    // When an Elder or Admin changes this account's roles, setAccess touches
    // users/{uid}; refresh the token so the new roles apply at once.
    const [{ doc, onSnapshot }, db] = await Promise.all([import('firebase/firestore'), getDb()]);
    if (auth.currentUser?.uid !== user.uid) return;
    let first = true;
    watchAccount = onSnapshot(
      doc(db, 'users', user.uid),
      () => {
        if (first) {
          first = false;
          return;
        }
        void readToken(user, true);
      },
      () => {
        /* Not readable yet: nothing to watch. */
      },
    );
  });
}
