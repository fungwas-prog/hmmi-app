// Asking the people on an event's cards whether they are coming (see functions/src/ask.ts).
import { getFns } from './firebase';

export interface Asked {
  /** People with an account in the app. */
  app: string[];
  /** Those whose phone was told. */
  told: string[];
  /** Let onto the event a moment ago: ask again. */
  notYet: string[];
}
/** Null when it cannot be asked now (no signal). */
export async function askComing(planId: string, people: string[], send: boolean): Promise<Asked | null> {
  if (!navigator.onLine || !people.length) return null;
  try {
    const { httpsCallable } = await import('firebase/functions');
    const call = httpsCallable<unknown, Asked>(await getFns(), 'askComing');
    let r = (await call({ planId, people, send })).data;
    for (const wait of [2000, 5000, 10000]) {
      if (!r.notYet.length) break;
      await new Promise((ok) => setTimeout(ok, wait));
      r = (await call({ planId, people, send })).data;
    }
    return r;
  } catch {
    return null;
  }
}
