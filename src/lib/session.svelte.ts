import { onAuthStateChanged, type User } from 'firebase/auth';
import { claimsFrom, sessionExpired, type AccessClaims } from '../../shared/roles';
import { auth, getDb } from './firebase';
import { finishSignInAs, signOutAndWipe } from './auth';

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

/** What the account record says, compared with what the session holds. */
function matches(want: { roles: string[]; personId: string | null }): boolean {
  const cur = session.current;
  const have = cur.status === 'ready' ? { roles: cur.access.roles as string[], personId: cur.access.personId } : null;
  if (want.roles.length === 0) return have === null;
  return (
    have !== null && have.personId === want.personId && [...have.roles].sort().join() === [...want.roles].sort().join()
  );
}

let syncing = false;
/**
 * When an Elder or Admin changes this account's roles, setAccess updates
 * users/{uid}. Refresh the token until it carries the same roles: the record
 * can arrive a moment before the new roles reach the token.
 */
async function syncRoles(user: User, want: { roles: string[]; personId: string | null }) {
  if (syncing || matches(want)) return;
  syncing = true;
  try {
    for (const wait of [0, 1000, 2000, 4000, 8000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      if (auth.currentUser?.uid !== user.uid) return;
      // Removing access also revokes the account's sessions: the refresh then fails and Firebase signs out.
      const ok = await readToken(user, true).then(
        () => true,
        () => false,
      );
      if (!ok || matches(want)) return;
    }
  } finally {
    syncing = false;
  }
}

export function startSession() {
  // A sign-out always ends in a page reload; a marker left from an interrupted one must not stick.
  sessionStorage.removeItem('hmmi:wiping');
  // Test copy: an Admin's "Sign in as" continues after the reload that cleared this phone.
  void finishSignInAs();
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
    watchAccount = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (!snap.exists()) return;
        // Signed out from every phone (a lost phone): wipe this one once it hears of it.
        const out = (snap.get('signedOutAt') as { toMillis?: () => number } | undefined)?.toMillis?.();
        if (out)
          void user.getIdTokenResult().then((t) => {
            if (out > Date.parse(t.authTime))
              void signOutAndWipe('This account was signed out on all phones. Sign in again to continue.');
          });
        void syncRoles(user, {
          roles: (snap.get('roles') as string[] | undefined) ?? [],
          personId: (snap.get('personId') as string | null) ?? null,
        });
      },
      () => {
        /* Not readable yet: nothing to watch. */
      },
    );
  });
}
