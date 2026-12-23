/** Home's "Waiting for you": what needs this person now, and news on their own requests. */
import type { MyJob } from './cards.js';
import { kindsHandled, type CareKind, type CareRequest } from './care.js';
import { STATUS_LABEL, stepsFor, type ExpenseRequest, type RequestStatus } from './expenses.js';
import { addDays } from './attendance.js';
import type { IconName } from './icons.js';
import type { Role } from './roles.js';

export interface WaitingLine {
  key: string;
  tab: 'expenses' | 'care' | 'finance' | 'planner';
  icon: IconName;
  text: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Money received whose amount this person may confirm. */
export const moneyLines = (n: number): WaitingLine[] =>
  n
    ? [
        {
          key: 'money-in',
          tab: 'expenses',
          icon: 'cash',
          text: `${plural(n, 'amount received', 'amounts received')} to confirm`,
        },
      ]
    : [];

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
      tab: 'finance',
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

/** The person's own planner cards that need them: an answer, something overdue, or due within the week. */
export function plannerLines(jobs: readonly MyJob[], today: string): WaitingLine[] {
  const week = addDays(today, 7);
  const out: WaitingLine[] = [];
  const add = (key: string, icon: IconName, list: readonly MyJob[], one: string, many: string) => {
    if (!list.length) return;
    const j = list[0]!;
    out.push({
      key,
      tab: 'planner',
      icon,
      text: list.length === 1 ? `${j.title} (${j.plan}): ${one}` : `${list.length} planner jobs ${many}`,
    });
  };
  const late = jobs.filter((j) => j.late);
  const ask = jobs.filter((j) => !j.late && j.ask);
  const soon = jobs.filter((j) => !j.late && !j.ask && j.next >= today && j.next <= week);
  add('plan-late', 'alarm', late, 'overdue', 'are overdue');
  add('plan-ask', 'planner', ask, 'will you be there?', 'to answer: will you be there?');
  add('plan-soon', 'planner', soon, 'in the next 7 days', 'in the next 7 days');
  // Once a week (Monday): the jobs further off, so that one that is stuck is said in good time.
  const later = jobs.filter((j) => !j.late && !j.ask && !(j.next >= today && j.next <= week));
  if (new Date(`${today}T12:00:00Z`).getUTCDay() === 1)
    add('plan-check', 'planner', later, 'still on track? If not, tap “I’m stuck”', 'further off: still on track?');
  return out;
}

/** The morning reminder: what is waiting for one person, in one notification (null when nothing is). */
export function morningNotice(lines: readonly WaitingLine[]): { title: string; body: string; tab: 'home' } | null {
  if (!lines.length) return null;
  const shown = lines.slice(0, 4).map((l) => l.text);
  const more = lines.length - shown.length;
  return {
    title: `Good morning: ${lines.length} waiting for you`,
    body: [...shown, ...(more ? [`and ${more} more`] : [])].join('\n'),
    tab: 'home',
  };
}
