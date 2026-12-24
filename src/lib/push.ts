import { linkTarget } from '../../shared/cards/links';
import { here } from './device';
// Push notifications on this phone: turn on (asks the phone's permission), keep the
// token up to date, and ask the server to notify others after an action.
import { Capacitor } from '@capacitor/core';
import { app, auth, getDb, getFns, usingEmulators } from './firebase';

const KEY = 'hmmi:push';
const native = () => Capacitor.isNativePlatform();

export function pushSupported(): boolean {
  if (native()) return true;
  return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
}
export const pushOn = () => localStorage.getItem(KEY) === 'on';

async function token(): Promise<string> {
  if (usingEmulators) return `emulator-${auth.currentUser!.uid}`;
  if (native()) {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
    return (await FirebaseMessaging.getToken()).token;
  }
  const [{ getMessaging, getToken }, reg] = await Promise.all([
    import('firebase/messaging'),
    navigator.serviceWorker.ready,
  ]);
  return getToken(getMessaging(app), { serviceWorkerRegistration: reg });
}

async function save(t: string) {
  const user = auth.currentUser;
  if (!user) return;
  const roles = ((await user.getIdTokenResult()).claims.roles as string[] | undefined) ?? [];
  const [{ doc, serverTimestamp, setDoc }, db] = await Promise.all([import('firebase/firestore'), getDb()]);
  await setDoc(doc(db, 'pushTokens', t), {
    uid: user.uid,
    roles,
    platform: native() ? 'android' : 'web',
    at: serverTimestamp(),
  });
  localStorage.setItem(`${KEY}:token`, t);
}

/** Asks the phone for permission and registers it. Returns a message for the person. */
export async function enablePush(): Promise<string> {
  try {
    if (native()) {
      const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
      if ((await FirebaseMessaging.requestPermissions()).receive !== 'granted')
        return 'Notifications are blocked. Allow them for HMMI in the phone’s settings.';
    } else if (!usingEmulators && (await Notification.requestPermission()) !== 'granted') {
      return 'Notifications are blocked. Allow them for this site in the browser’s settings.';
    }
    await save(await token());
    localStorage.setItem(KEY, 'on');
    return `Notifications are on for ${here}.`;
  } catch (e) {
    return navigator.onLine
      ? `Could not turn on notifications: ${(e as Error).message}`
      : 'Connect to the internet first.';
  }
}

/** Turns them off on this phone. */
export async function disablePush() {
  localStorage.setItem(KEY, 'off');
  await forgetPush();
}

/** Removes this phone's token (on sign-out). */
export async function forgetPush() {
  const t = localStorage.getItem(`${KEY}:token`);
  if (!t) return;
  try {
    const [{ deleteDoc, doc }, db] = await Promise.all([import('firebase/firestore'), getDb()]);
    await deleteDoc(doc(db, 'pushTokens', t));
  } catch {
    /* offline: the server forgets it when it stops working */
  }
  localStorage.removeItem(`${KEY}:token`);
}

/** On start: tokens and roles change; keep this phone's entry current. */
export async function refreshPush() {
  if (!pushOn() || !navigator.onLine) return;
  try {
    await save(await token());
  } catch {
    /* try again next time */
  }
}

/**
 * After an action, asks the server to tell those who should know. The record may still
 * be on its way from this phone's queue, so it tries a few times.
 */
export function notifyOthers(kind: 'announcement' | 'expense' | 'care' | 'money', id: string) {
  void (async () => {
    const { httpsCallable } = await import('firebase/functions');
    const call = httpsCallable<unknown, { retry?: boolean }>(await getFns(), 'notify');
    for (const wait of [1500, 4000, 10000, 30000]) {
      await new Promise((r) => setTimeout(r, wait));
      if (!navigator.onLine) continue;
      const r = await call({ kind, id }).catch(() => ({ data: { retry: true } }));
      if (!r.data.retry) return;
    }
  })();
}

/** The screen a tapped notification opens (web: ?tab=…; Android: the notification's data). */
export async function onPushTap(go: (tab: string) => void) {
  const params = new URLSearchParams(location.search);
  const tab = params.get('tab');
  if (tab) {
    // A link to one event or card (from a message): the Planner opens at it.
    const at = linkTarget(location.search);
    if (at)
      sessionStorage.setItem(
        'hmmi:cards',
        JSON.stringify({ view: 'tree', plan: at.plan, card: at.card, open: [at.plan], linked: true }),
      );
    go(tab);
    history.replaceState(null, '', location.pathname + location.hash);
  }
  if (native()) {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
    await FirebaseMessaging.addListener('notificationActionPerformed', (e) => {
      const t = (e.notification.data as { tab?: string } | undefined)?.tab;
      if (t) go(t);
    });
  }
}
