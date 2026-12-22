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

/** Words that say what kind of expense it is. */
const KINDS: [RegExp, RegExp][] = [
  [/fuel/i, /\b(fuel|petrol|diesel)\b/i],
  [/transport/i, /\b(transport|bus|buses|taxi|cab|fares?|lift)\b/i],
  [/clean/i, /\b(clean\w*|soap|detergent|brooms?|mops?|bleach|tissues?|toilet (paper|rolls?))\b/i],
  [/airtime|data/i, /\b(airtime|bundles?|internet|wi-?fi|talk ?time|data)\b/i],
  [/stationery/i, /\b(stationery|pens?|pencils?|a4|envelopes?|toner|ink|notebooks?|staples?)\b/i],
];
/**
 * The kind of expense its words suggest, from the church's routine list ('' when they say
 * nothing, or could be more than one). Buying a thing for transport or cleaning is not it.
 */
export function guessKind(purpose: string, routine: readonly string[]): string {
  if (/\b(repair|service|hire|build|install)\w*\b/i.test(purpose)) return '';
  const hits = routine.filter(
    (r) =>
      KINDS.some(([name, words]) => name.test(r) && words.test(purpose)) ||
      purpose.toLowerCase().includes(r.trim().toLowerCase()),
  );
  // Fuel for the bus is fuel.
  const one = hits.some((r) => /fuel/i.test(r)) ? hits.filter((r) => !/transport/i.test(r)) : hits;
  return one.length === 1 ? one[0]! : '';
}
/** The department a request is for: named in it, else the asker's own (when they have one only). */
export function guessDepartment(purpose: string, departments: readonly string[], mine: readonly string[]): string {
  const p = ` ${purpose.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const named = departments.filter((d) => {
    const n = d
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    return n.length > 2 && (p.includes(` ${n} `) || (n.endsWith('s') && p.includes(` ${n.slice(0, -1)} `)));
  });
  if (named.length) return named.length === 1 ? named[0]! : '';
  return mine.length === 1 ? mine[0]! : '';
}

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
