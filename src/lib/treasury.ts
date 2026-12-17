// The church's approval rules and the Treasury summary (see shared/approvals.ts and
// shared/treasury.ts): read once and kept, and the server asked to bring the summary up to date.
import { doc, getDoc } from 'firebase/firestore';
import { getDb, getFns } from './firebase';
import { rulesFrom, routeFor, type ApprovalRules } from '../../shared/approvals';
import { isTreasurer, type Role } from '../../shared/roles';

let cached: Promise<ApprovalRules> | null = null;

/** The approval rules (the defaults until they are read, and with no signal). */
export function approvalRules(): Promise<ApprovalRules> {
  cached ??= getDb()
    .then((db) => getDoc(doc(db, 'config', 'approvals')))
    .then((d) => rulesFrom(d.data()))
    .catch(() => {
      cached = null;
      return rulesFrom(undefined);
    });
  return cached;
}
/** After the Admin changes them. */
export const forgetRules = () => (cached = null);

/** The fields every new request carries: its kind of expense and where it goes. */
export async function routing(amount: number, category: string, roles: readonly Role[]) {
  const rules = await approvalRules();
  const x = routeFor(amount, category, isTreasurer(roles), rules);
  return { category, route: x.route, need: x.need, approverIds: [], approverNames: [] };
}

/**
 * Ask the server to bring the Treasury summary up to date (quietly; it is asked again later).
 * A change just saved may still be in the outbox, so it is asked once more a few seconds on.
 */
let again: ReturnType<typeof setTimeout> | null = null;
export async function refreshTreasury(): Promise<void> {
  if (again) clearTimeout(again);
  again = setTimeout(() => {
    again = null;
    void ask();
  }, 4000);
  await ask();
}
async function ask(): Promise<void> {
  if (!navigator.onLine) return;
  try {
    const { httpsCallable } = await import('firebase/functions');
    await httpsCallable(await getFns(), 'refreshTreasury')({});
  } catch {
    // Not now: the next money action or visit asks again.
  }
}
