/** Home's "Waiting for you": what needs this person now, and news on their own requests. */
import { kindsHandled, type CareKind, type CareRequest } from './care.js';
import { STATUS_LABEL, stepsFor, type ExpenseRequest, type RequestStatus } from './expenses.js';
import type { IconName } from './icons.js';
import { kwacha } from './finance.js';
import type { PlanSummary } from './planner.js';
import { isElder, type Role } from './roles.js';

export interface WaitingLine {
  key: string;
  tab: 'expenses' | 'care' | 'planner';
  icon: IconName;
  text: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Money requests this person can move on now. */
export function expenseLines(requests: readonly ExpenseRequest[], uid: string, roles: readonly Role[]): WaitingLine[] {
  const count = { approve: 0, send: 0, pay: 0 };
  for (const r of requests) {
    const steps = stepsFor(r, uid, roles);
    if (steps.includes('approve')) count.approve++;
    else if (steps.includes('send')) count.send++;
    else if (steps.includes('pay')) count.pay++;
  }
  const out: WaitingLine[] = [];
  if (count.approve)
    out.push({
      key: 'exp-approve',
      tab: 'expenses',
      icon: 'cash',
      text: `${plural(count.approve, 'request', 'requests')} to approve`,
    });
  if (count.send)
    out.push({
      key: 'exp-send',
      tab: 'expenses',
      icon: 'cash',
      text: `${plural(count.send, 'request', 'requests')} to send to the Treasury once the money is in`,
    });
  if (count.pay)
    out.push({
      key: 'exp-pay',
      tab: 'expenses',
      icon: 'cash',
      text: `${plural(count.pay, 'approved request', 'approved requests')} to pay out`,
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
    return n ? [{ key: `care-${k}`, tab: 'care', icon: 'help', text: `${plural(n, ...KIND_WORDS[k])} waiting` }] : [];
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
          ? `declined${r.declineNote ? ` — “${r.declineNote}”` : ''}`
          : STATUS_LABEL[r.status].toLowerCase()
      }`,
    }));
}

export interface PlannedVisit {
  id: string;
  name: string;
  how: string;
  date: string;
  time: string | null;
  who: string;
  status: string;
  followUp: string | null;
}

const HOW_ICON: Record<string, IconName> = {
  home: 'home',
  phone: 'call',
  whatsapp: 'chat',
  hospital: 'hospital',
  church: 'church',
};

/**
 * Reminders for the visitation team: visits today and tomorrow (marked when the person
 * is one of those going), planned visits now past but not recorded, and follow-ups due.
 */
export function visitLines(
  visits: readonly PlannedVisit[],
  today: string,
  tomorrow: string,
  myName: string,
): WaitingLine[] {
  const first = myName.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  const mine = (v: PlannedVisit) =>
    first.length > 1 &&
    v.who
      .toLowerCase()
      .split(/[\s,&/]+/)
      .includes(first);
  const planned = visits.filter((v) => v.status === 'planned');
  const soon = planned
    .filter((v) => v.date === today || v.date === tomorrow)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  const out: WaitingLine[] = soon.slice(0, 6).map((v) => ({
    key: `visit-${v.id}`,
    tab: 'care',
    icon: HOW_ICON[v.how] ?? 'home',
    text: `${v.name} — ${v.date === today ? 'today' : 'tomorrow'}${v.time ? ` at ${v.time}` : ''} · ${v.who}${mine(v) ? ' (you)' : ''}`,
  }));
  const late = planned.filter((v) => v.date < today).length;
  if (late)
    out.push({
      key: 'visit-late',
      tab: 'care',
      icon: 'alarm',
      text: `${plural(late, 'past visit', 'past visits')} to record how it went`,
    });
  const follow = visits.filter((v) => v.status === 'done' && v.followUp && v.followUp <= tomorrow).length;
  if (follow)
    out.push({
      key: 'visit-follow',
      tab: 'care',
      icon: 'repeat',
      text: `${plural(follow, 'follow-up', 'follow-ups')} due`,
    });
  return out;
}

export interface PlanApprovalRow {
  id: string;
  title: string;
  status: string;
  summary?: PlanSummary | null;
}

/** Priced plan items waiting for the Elders' approval (from background plan summaries). */
export function planLines(plans: readonly PlanApprovalRow[], roles: readonly Role[]): WaitingLine[] {
  if (!isElder(roles)) return [];
  const out: WaitingLine[] = [];
  for (const p of plans) {
    if (p.status === 'done' || p.status === 'cancelled') continue;
    const n = p.summary?.waitingApprovalCount ?? 0;
    if (n <= 0) continue;
    const amt = p.summary?.waitingApprovalAmount ?? 0;
    out.push({
      key: `plan-approve-${p.id}`,
      tab: 'planner',
      icon: 'programme',
      text: `${plural(n, 'priced item', 'priced items')}${amt ? ` (${kwacha(amt)})` : ''} in ${p.title} to approve`,
    });
  }
  return out;
}
