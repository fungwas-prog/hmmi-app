// The error log: problems on members' phones, recorded for the Admin (Admin → Error log).
// At most 10 a session, without personal data: the message, where, and the phone.
import { auth, getDb } from './firebase';

let sent = 0;
const seen = new Set<string>();

export async function logError(message: string, stack = '', where = location.hash || 'app') {
  const text = message.slice(0, 500);
  if (sent >= 10 || seen.has(text) || !auth.currentUser) return;
  // Errors from browser extensions and network blips are not the app's.
  if (/extension:|ResizeObserver loop|Load failed|Failed to fetch|NetworkError/i.test(text + stack)) return;
  seen.add(text);
  sent++;
  try {
    const [{ addDoc, collection, serverTimestamp }, db] = await Promise.all([import('firebase/firestore'), getDb()]);
    await addDoc(collection(db, 'errorLog'), {
      message: text,
      stack: stack.slice(0, 2000),
      where: where.slice(0, 100),
      device: navigator.userAgent.slice(0, 200),
      by: auth.currentUser.uid,
      at: serverTimestamp(),
    });
  } catch {
    /* Logging must never cause another error. */
  }
}

export function catchErrors() {
  addEventListener('error', (e) => void logError(String(e.message || e.error), String(e.error?.stack ?? '')));
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { message?: string; stack?: string } | undefined;
    void logError(String(r?.message ?? r), String(r?.stack ?? ''));
  });
}
