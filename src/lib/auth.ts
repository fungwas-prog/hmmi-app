import { THEME_KEY } from './theme.svelte';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithCredential,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, getFns, getDb } from './firebase';

/** Local databases whose names start with this hold shared content (hymns, Bible) and survive sign-out. */
export const CONTENT_DB_PREFIX = 'hmmi-content-';

export async function signInWithGoogle(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    // Native account picker; Google blocks its sign-in page inside app web views.
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;
    if (!idToken) throw new Error('Google sign-in did not return a token.');
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    return;
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(auth, provider);
}

/** Seconds since this account last signed in (approving money needs under 600). */
export async function secondsSinceSignIn(): Promise<number> {
  const user = auth.currentUser;
  if (!user) return Infinity;
  const t = await user.getIdTokenResult();
  return (Date.now() - Date.parse(t.authTime)) / 1000;
}

/**
 * Asks the person to choose their Google account again, to confirm it is them
 * (before approving money). Refreshes the token so the database sees the new time.
 */
export async function confirmIdentity(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in.');
  if (Capacitor.isNativePlatform()) {
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;
    if (!idToken) throw new Error('Google sign-in did not return a token.');
    await reauthenticateWithCredential(user, GoogleAuthProvider.credential(idToken));
  } else {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account', login_hint: user.email ?? '' });
    await reauthenticateWithPopup(user, provider);
  }
  await user.getIdToken(true);
}

/**
 * Signs out and removes this person's data from the phone, so the next person
 * on a shared phone sees nothing of theirs (Version 55, finding 5).
 */
export async function signOutAndWipe(notice?: string): Promise<void> {
  if (notice) sessionStorage.setItem('hmmi:notice', notice);
  // Keeps the screen on "Signing out…" until the page reloads clean.
  sessionStorage.setItem('hmmi:wiping', '1');
  // This phone stops taking the person's notifications.
  await import('./push').then((m) => m.forgetPush()).catch(() => {});
  // Delete the data first and sign out after, so the sign-in screen only
  // appears once nothing of this person's is left on the phone.
  const [{ clearIndexedDbPersistence, terminate }, db] = await Promise.all([import('firebase/firestore'), getDb()]);
  await terminate(db);
  await clearIndexedDbPersistence(db).catch(() => {});
  if (Capacitor.isNativePlatform()) await FirebaseAuthentication.signOut().catch(() => {});
  await signOut(auth);
  const keepNotice = sessionStorage.getItem('hmmi:notice');
  const signInAs = sessionStorage.getItem('hmmi:sign-in-as');
  // The look chosen for this phone is not anyone's data: it stays.
  const look = localStorage.getItem(THEME_KEY);
  localStorage.clear();
  if (look) localStorage.setItem(THEME_KEY, look);
  sessionStorage.clear();
  if (keepNotice) sessionStorage.setItem('hmmi:notice', keepNotice);
  // Test copy: the next account to sign in as, once this one's data is gone.
  if (signInAs) sessionStorage.setItem('hmmi:sign-in-as', signInAs);
  if ('databases' in indexedDB) {
    const dbs = await indexedDB.databases();
    await Promise.all(
      dbs
        .map((d) => d.name)
        .filter((name): name is string => !!name && !name.startsWith(CONTENT_DB_PREFIX))
        .filter((name) => !name.startsWith('firebaseLocalStorageDb'))
        .map(
          (name) =>
            new Promise<void>((resolve) => {
              const req = indexedDB.deleteDatabase(name);
              req.onsuccess = req.onerror = req.onblocked = () => resolve();
            }),
        ),
    );
  }
  // Start clean: Firestore cannot be reopened after terminate().
  location.reload();
}

/**
 * Test-only sign-in for the emulator. Compiled out of real builds, because
 * VITE_USE_EMULATORS is replaced with a constant at build time.
 */
export function installEmulatorTestHooks() {
  if (import.meta.env.VITE_USE_EMULATORS !== 'true') return;
  (window as unknown as Record<string, unknown>).__hmmiTestSignIn = async (email: string) => {
    const fake = JSON.stringify({ sub: `google-${email}`, email, email_verified: true });
    await signInWithCredential(auth, GoogleAuthProvider.credential(fake));
  };
}

/**
 * Test copy only: sign in as another account (Admin → Sign in as). This phone's data is
 * removed first, then the page reloads and signs in as them.
 */
export async function signInAsAccount(uid: string): Promise<void> {
  const [{ httpsCallable }, fns] = await Promise.all([import('firebase/functions'), getFns()]);
  const { data } = await httpsCallable<unknown, { token: string }>(fns, 'signInAs')({ uid });
  sessionStorage.setItem('hmmi:sign-in-as', data.token);
  await signOutAndWipe();
}

/** Finishes a "Sign in as" begun before the reload. */
export async function finishSignInAs(): Promise<void> {
  const token = sessionStorage.getItem('hmmi:sign-in-as');
  if (!token) return;
  sessionStorage.removeItem('hmmi:sign-in-as');
  const { signInWithCustomToken } = await import('firebase/auth');
  await signInWithCustomToken(auth, token).catch(() => {});
}
