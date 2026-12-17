/**
 * The Treasury at a glance (kept by the server in treasury/summary, so Elders can see how
 * much is free before approving without reading the receipts themselves):
 * - received: receipts and collections a second Treasurer has approved (from the opening date);
 * - promised: what pledges still owe;
 * - paid out: requests paid;
 * - cash in hand: the opening balance, plus received, less paid out;
 * - approved, not yet paid: requests waiting for the Treasury to pay;
 * - free to approve: cash in hand less what is approved and not yet paid.
 */
import type { ApprovalRules } from './approvals.js';

export interface Pledge {
  id: string;
  /** Who promised it: a member, a family, or a name. */
  giverName: string;
  personId: string | null;
  familyId: string | null;
  fund: string;
  /** For a project (a plan of kind project), if any. */
  planId: string | null;
  amount: number;
  date: string;
  note: string | null;
  /** Closed: no more is expected (what came in still counts). */
  status: 'open' | 'closed';
}

export interface MoneyIn {
  amount: number;
  date: string;
  status: string;
  planId?: string | null;
  pledgeId?: string | null;
}

export interface MoneyOut {
  amount: number;
  status: string;
  paidDate?: string | null;
  planId?: string | null;
}

export interface TreasurySummary {
  received: number;
  promised: number;
  paidOut: number;
  cash: number;
  held: number;
  free: number;
  /** Receipts and collections waiting for a second Treasurer (not counted yet). */
  unconfirmed: number;
  /** Per project: received, paid out and held. */
  projects: Record<string, { received: number; paid: number; held: number }>;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** What has come in against each pledge (approved receipts only). */
export function pledgeReceived(money: readonly MoneyIn[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of money)
    if (m.pledgeId && m.status === 'approved') out[m.pledgeId] = r2((out[m.pledgeId] ?? 0) + m.amount);
  return out;
}

export function treasurySummary(
  money: readonly MoneyIn[],
  requests: readonly MoneyOut[],
  pledges: readonly Pledge[],
  rules: Pick<ApprovalRules, 'openingBalance' | 'openingDate'>,
): TreasurySummary {
  const from = rules.openingDate;
  const counted = (d: string | null | undefined) => !from || (!!d && d >= from);
  const projects: TreasurySummary['projects'] = {};
  const proj = (id: string) => (projects[id] ??= { received: 0, paid: 0, held: 0 });
  let received = 0;
  let unconfirmed = 0;
  for (const m of money) {
    if (!counted(m.date)) continue;
    if (m.status === 'approved') {
      received += m.amount;
      if (m.planId) proj(m.planId).received += m.amount;
    } else if (m.status === 'pending') unconfirmed += m.amount;
  }
  let paidOut = 0;
  let held = 0;
  for (const r of requests) {
    if (r.status === 'paid' && counted(r.paidDate)) {
      paidOut += r.amount;
      if (r.planId) proj(r.planId).paid += r.amount;
    } else if (r.status === 'approved') {
      held += r.amount;
      if (r.planId) proj(r.planId).held += r.amount;
    }
  }
  const got = pledgeReceived(money);
  const promised = pledges
    .filter((p) => p.status === 'open')
    .reduce((a, p) => a + Math.max(0, p.amount - (got[p.id] ?? 0)), 0);
  const cash = rules.openingBalance + received - paidOut;
  for (const p of Object.values(projects)) {
    p.received = r2(p.received);
    p.paid = r2(p.paid);
    p.held = r2(p.held);
  }
  return {
    received: r2(received),
    promised: r2(promised),
    paidOut: r2(paidOut),
    cash: r2(cash),
    held: r2(held),
    free: r2(cash - held),
    unconfirmed: r2(unconfirmed),
    projects,
  };
}

export const EMPTY_SUMMARY: TreasurySummary = {
  received: 0,
  promised: 0,
  paidOut: 0,
  cash: 0,
  held: 0,
  free: 0,
  unconfirmed: 0,
  projects: {},
};

/** A summary as stored (missing numbers read as 0). */
export function summaryFrom(d: Record<string, unknown> | undefined): TreasurySummary {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    received: n(d?.received),
    promised: n(d?.promised),
    paidOut: n(d?.paidOut),
    cash: n(d?.cash),
    held: n(d?.held),
    free: n(d?.free),
    unconfirmed: n(d?.unconfirmed),
    projects: (d?.projects as TreasurySummary['projects']) ?? {},
  };
}
