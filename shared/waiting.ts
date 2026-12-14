/** Home's "Waiting for you": what needs this person now, and news on their own requests. */
import { kindsHandled, type CareKind, type CareRequest } from './care.js';
import { STATUS_LABEL, stepsFor, type ExpenseRequest, type RequestStatus } from './expenses.js';
import type { Role } from './roles.js';

export interface WaitingLine {
  key: string;
  tab: 'expenses' | 'care';
  icon: string;
  text: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Expense requests this person can move on now. */
export function expenseLines(requests: readonly ExpenseRequest[], uid: string, roles: readonly Role[]): WaitingLine[] {
  const count = { submitted: 0, reviewed: 0, approved: 0 };
  for (const r of requests)
    if (stepsFor(r, uid, roles).length && r.status in count) count[r.status as keyof typeof count]++;
  const out: WaitingLine[] = [];
  if (count.submitted)
    out.push({
      key: 'exp-recommend',
      tab: 'expenses',
      icon: '💵',
      text: `${plural(count.submitted, 'expense request', 'expense requests')} to recommend`,
    });
  if (count.reviewed)
    out.push({
      key: 'exp-approve',
      tab: 'expenses',
      icon: '💵',
      text: `${plural(count.reviewed, 'expense request', 'expense requests')} to approve`,
    });
  if (count.approved)
    out.push({
      key: 'exp-pay',
      tab: 'expenses',
      icon: '💵',
      text: `${plural(count.approved, 'approved request', 'approved requests')} to pay out`,
    });
  return out;
}

const KIND_WORDS: Record<CareKind, [string, string]> = {
  prayer: ['prayer request', 'prayer requests'],
  help: ['request for help', 'requests for help'],
  visit: ['visit to make', 'visits to make'],
};

/** Open care requests for this person's team, not yet taken by anyone. */
export function careLines(requests: readonly CareRequest[], uid: string, roles: readonly Role[]): WaitingLine[] {
  const kinds = kindsHandled(roles);
  return kinds.flatMap((k): WaitingLine[] => {
    const n = requests.filter((r) => r.kind === k && r.status === 'open' && r.by !== uid).length;
    return n ? [{ key: `care-${k}`, tab: 'care', icon: '🤝', text: `${plural(n, ...KIND_WORDS[k])} waiting` }] : [];
  });
}

/**
 * The person's own requests that moved on since they last looked: `seen` holds the
 * status each had then. A new request (not in `seen`) is not news.
 */
export function newsLines(mine: readonly ExpenseRequest[], seen: Readonly<Record<string, RequestStatus>>) {
  return mine
    .filter((r) => seen[r.id] && seen[r.id] !== r.status)
    .map((r) => ({
      id: r.id,
      status: r.status,
      text: `${r.purpose}: ${
        r.status === 'rejected'
          ? `rejected${r.elderNote || r.treasurerNote ? ` — “${r.elderNote ?? r.treasurerNote}”` : ''}`
          : STATUS_LABEL[r.status].toLowerCase()
      }`,
    }));
}
