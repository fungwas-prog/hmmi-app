/**
 * Treasury-funded projects. A receipt or collection may name a project plan
 * (entry.planId). A Cloud Function copies what the project needs to know into
 * plans/{planId}/allocations/{entryNo} (date, fund, amount, kind and status: never
 * the giver or the note) and keeps plans/{planId}/money/totals up to date: gifts
 * confirmed and waiting, what was asked of the Treasury against each budget line,
 * and what was paid. Nobody's phone writes either.
 */

export type AllocationStatus = 'pending' | 'confirmed' | 'voided';

export interface Allocation {
  date: string;
  fund: string;
  amount: number;
  kind: 'receipt' | 'collection';
  status: AllocationStatus;
}

export interface Totals {
  /** Whether the plan is a project (only projects receive gifts). */
  project: boolean;
  confirmed: number;
  pending: number;
  gifts: number;
  /** Asked of the Treasury against each budget line, not counting rejected requests. */
  requested: Record<string, number>;
  /** Paid out by the Treasury for the plan. */
  paid: number;
  /** Paid out against each budget line (a card). */
  paidLine: Record<string, number>;
}

export const EMPTY_TOTALS: Totals = {
  project: false,
  confirmed: 0,
  pending: 0,
  gifts: 0,
  requested: {},
  paid: 0,
  paidLine: {},
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** A finance entry's status as the project sees it. */
export function allocationStatus(status: unknown): AllocationStatus {
  return status === 'approved' ? 'confirmed' : status === 'rejected' ? 'voided' : 'pending';
}

/** What a project may know of a receipt or collection: no giver, no note, no reference. */
export function allocationFor(entry: Record<string, unknown>): Allocation {
  return {
    date: String(entry.date ?? ''),
    fund: String(entry.fund ?? ''),
    amount: round2(num(entry.amount)),
    kind: entry.kind === 'collection' ? 'collection' : 'receipt',
    status: allocationStatus(entry.status),
  };
}

/** Gifts to a project: confirmed (approved by a second Treasurer) and waiting. Voided ones are left out. */
export function fundingTotals(entries: Record<string, unknown>[]) {
  let confirmed = 0;
  let pending = 0;
  let gifts = 0;
  for (const e of entries) {
    const s = allocationStatus(e.status);
    if (s === 'voided') continue;
    gifts++;
    if (s === 'confirmed') confirmed += num(e.amount);
    else pending += num(e.amount);
  }
  return { confirmed: round2(confirmed), pending: round2(pending), gifts };
}

/** Requests to the Treasury for a plan: asked per budget line (rejected ones left out) and paid. */
export function spendingTotals(requests: Record<string, unknown>[]) {
  const requested: Record<string, number> = {};
  const paidLine: Record<string, number> = {};
  let paid = 0;
  for (const r of requests) {
    if (r.status === 'rejected') continue;
    const line = typeof r.budgetLineId === 'string' ? r.budgetLineId : '';
    if (line) requested[line] = round2((requested[line] ?? 0) + num(r.amount));
    if (r.status === 'paid') {
      paid += num(r.amount);
      if (line) paidLine[line] = round2((paidLine[line] ?? 0) + num(r.amount));
    }
  }
  return { requested, paid: round2(paid), paidLine };
}

/** Reads the totals document (missing fields count as nothing). */
export function totalsFrom(d: Record<string, unknown> | undefined): Totals {
  if (!d) return { ...EMPTY_TOTALS, requested: {}, paidLine: {} };
  const req = (d.requested && typeof d.requested === 'object' ? d.requested : {}) as Record<string, unknown>;
  const byLine = (d.paidLine && typeof d.paidLine === 'object' ? d.paidLine : {}) as Record<string, unknown>;
  return {
    project: d.project === true,
    confirmed: num(d.confirmed),
    pending: num(d.pending),
    gifts: num(d.gifts),
    requested: Object.fromEntries(Object.entries(req).map(([k, v]) => [k, num(v)])),
    paid: num(d.paid),
    paidLine: Object.fromEntries(Object.entries(byLine).map(([k, v]) => [k, num(v)])),
  };
}

export interface RequestCheck {
  /** Asked against the line already, not counting this request. */
  already: number;
  /** This request and the others together go past the approved line. */
  overLine: boolean;
  /** Everything asked for the project goes past the gifts confirmed so far (projects only). */
  overFunds: boolean;
}

/**
 * How a request (or one being made) stands against its budget line and the project's funds.
 * `counted` is true when the totals already include this request.
 */
export function checkRequest(
  amount: number,
  line: { id: string; amount: number },
  totals: Totals,
  counted: boolean,
): RequestCheck {
  const already = round2(Math.max(0, (totals.requested[line.id] ?? 0) - (counted ? amount : 0)));
  const asked = Object.values(totals.requested).reduce((a, b) => a + b, 0) + (counted ? 0 : amount);
  return {
    already,
    overLine: round2(already + amount) > line.amount,
    overFunds: totals.project && round2(asked) > totals.confirmed,
  };
}
