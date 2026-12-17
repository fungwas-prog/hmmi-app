/**
 * How a request for church money is approved (the church's own rules, set by the Admin):
 * - at or below the limit, or a routine expense: straight to the Treasury, no approval;
 * - raised by a Treasurer: a different Treasurer approves;
 * - otherwise: the set number of Elders, each counted once.
 * Nobody approves their own request. Nothing is approved or paid until the money is there
 * (the Treasury summary says how much is free).
 * Keep the defaults in step with firestore.rules (the expenseRequests rules).
 */
import { isElder, isTreasurer, type Role } from './roles.js';

export interface ApprovalRules {
  /** Straight to the Treasury at or below this (K). */
  threshold: number;
  /** Elders needed for anything else. */
  eldersNeeded: number;
  /** Kinds of expense that go straight to the Treasury whatever the amount. */
  routine: string[];
  /** Cash the church held when the app started keeping its money (K), and from when. */
  openingBalance: number;
  openingDate: string | null;
}

export const DEFAULT_ROUTINE = ['Fuel', 'Transport refund', 'Cleaning materials', 'Airtime and data', 'Stationery'];

export const DEFAULT_RULES: ApprovalRules = {
  threshold: 500,
  eldersNeeded: 2,
  routine: DEFAULT_ROUTINE,
  openingBalance: 0,
  openingDate: null,
};

/** The rules as stored (config/approvals), with the defaults for anything missing. */
export function rulesFrom(d: Record<string, unknown> | undefined): ApprovalRules {
  const n = (v: unknown, f: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : f);
  return {
    threshold: n(d?.threshold, DEFAULT_RULES.threshold),
    eldersNeeded: Math.max(1, Math.round(n(d?.eldersNeeded, DEFAULT_RULES.eldersNeeded))),
    routine: Array.isArray(d?.routine)
      ? (d.routine as unknown[]).filter((x): x is string => typeof x === 'string' && !!x.trim())
      : DEFAULT_ROUTINE,
    openingBalance: n(d?.openingBalance, 0),
    openingDate: typeof d?.openingDate === 'string' && d.openingDate ? d.openingDate : null,
  };
}

export type Route = 'direct' | 'treasurer' | 'elders';

export interface Routing {
  route: Route;
  /** Approvals needed (0 for direct). */
  need: number;
  /** Why it goes straight to the Treasury. */
  why: string;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const isRoutine = (rules: ApprovalRules, category: string) => rules.routine.some((r) => same(r, category));

/** Where a request goes, from its amount, its kind of expense and who raises it. */
export function routeFor(amount: number, category: string, byTreasurer: boolean, rules: ApprovalRules): Routing {
  if (amount > 0 && amount <= rules.threshold)
    return { route: 'direct', need: 0, why: `it is at or below the K ${rules.threshold.toLocaleString('en')} limit` };
  if (isRoutine(rules, category)) return { route: 'direct', need: 0, why: `“${category}” is a routine expense` };
  if (byTreasurer) return { route: 'treasurer', need: 1, why: '' };
  return { route: 'elders', need: rules.eldersNeeded, why: '' };
}

/** The route in words, for the person raising it. */
export function routeText(x: Routing): string {
  if (x.route === 'direct') return `Goes straight to the Treasury, because ${x.why}.`;
  if (x.route === 'treasurer') return 'Raised by a Treasurer, so another Treasurer must approve it.';
  return `Needs approval from ${x.need} ${x.need === 1 ? 'Elder' : 'Elders'}.`;
}

/** What a request needs to know to be decided. */
export interface Decidable {
  requestedBy: string;
  status: string;
  route: Route;
  need: number;
  approverIds: string[];
}

/** Whether this person may approve (or decline) the request now. */
export function mayApprove(r: Decidable, uid: string, roles: readonly Role[]): boolean {
  if (r.status !== 'submitted' || r.requestedBy === uid || r.approverIds.includes(uid)) return false;
  if (r.route === 'elders') return isElder(roles);
  if (r.route === 'treasurer') return isTreasurer(roles);
  return false;
}

/** A routine or small request waiting only for the money: sent on by the Treasury or an Elder. */
export function maySend(r: Decidable, roles: readonly Role[]): boolean {
  return r.status === 'submitted' && r.route === 'direct' && (isTreasurer(roles) || isElder(roles));
}

/** Who a waiting request is waiting for, in words. */
export function waitingText(r: Decidable): string {
  if (r.route === 'direct') return 'No approval is needed; it waits for the money to be in the Treasury.';
  if (r.route === 'treasurer') return 'Needs another Treasurer to approve it.';
  const got = r.approverIds.length;
  return `Needs ${r.need} ${r.need === 1 ? 'Elder' : 'Elders'}: ${got} of ${r.need} so far.`;
}
