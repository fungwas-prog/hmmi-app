/** What is still to sort out on a card, the one thing to say about it in a list, and its dates. Part of the Planner (see shared/cards.ts). */
import { type Card, CARD_TYPES, num } from './model.js';
import { normName } from './names.js';
import { listOf, placesLeft } from './people.js';
import { type CardDate, cardDates } from './reminders.js';
import { attendOn, blockKind, DUE_KEY, named, peopleCost, type Roll, Tree } from './tree.js';

export type Job = 'stuck' | 'who' | 'confirm' | 'declined' | 'price' | 'when' | 'other';
/** The jobs, in the order to do them, and how many cards each is waiting on. */
export const JOBS: { key: Job; one: string; many: string }[] = [
  { key: 'stuck', one: 'is stuck', many: 'are stuck' },
  { key: 'who', one: 'needs someone', many: 'need someone' },
  { key: 'declined', one: 'said no', many: 'said no' },
  { key: 'confirm', one: 'to confirm', many: 'to confirm' },
  { key: 'price', one: 'needs a price or amount', many: 'need a price or amount' },
  { key: 'when', one: 'needs a date or time', many: 'need a date or time' },
  { key: 'other', one: 'needs another detail', many: 'need another detail' },
];
const PRICE = new Set([
  'No quantity',
  'No unit price',
  'No hire amount',
  'No transport amount',
  'No headcount',
  'No cost per head',
  'No budget',
]);
const WHEN = new Set(['No start time', 'No end time', 'No day of use', 'No due date', 'No finish date', 'No date']);
/** The job a missing thing belongs to. */
export function jobOf(b: string): Job {
  const k = blockKind(b);
  if (k === 'Stuck') return 'stuck';
  if (k === 'Needs someone' || k === 'Needs a leader') return 'who';
  if (k === 'Declined') return 'declined';
  if (k === 'Unconfirmed' || k === 'Awaiting reply' || k === 'Not all confirmed') return 'confirm';
  return PRICE.has(k) ? 'price' : WHEN.has(k) ? 'when' : 'other';
}
/** How many of something, from the name of what is bought: "Bulbs ×10" → 10. */
export function qtyFromTitle(title: string): number | null {
  const all = [...title.matchAll(/(?:^|[\s(])[×x*]\s?(\d{1,5})(?![\d.]|\s?(?:mm|cm|m|kg|g|l|ml|w|v)\b)/gi)];
  const n = all.length === 1 ? Number(all[0]![1]) : 0;
  return n > 0 ? n : null;
}
/** The dates that matter on a card now: not one only taken from the cards under it, nor one already met. */
export function liveDates(c: Card, tree: Tree): CardDate[] {
  if (c.done) return [];
  const met = c.type === 'advertising' ? !!c.d.sent : c.type === 'purchase' ? !!c.d.collected : false;
  const below = tree.kids(c.id).length ? tree.derivedDue(c.id) : '';
  const label = CARD_TYPES[c.type].fields.find((f) => f.k === DUE_KEY[c.type])?.l;
  return cardDates(c, tree).filter((x) => x.own || (!met && !(below && x.label === label)));
}
/** "Due today", "Due tomorrow" or "Due in 2 days" for a deadline that is close ('' otherwise). */
export function dueSoon(c: Card, tree: Tree, today: string): string {
  const x = liveDates(c, tree).find((d) => !d.own && d.label !== 'Start date' && d.date >= today);
  if (!x) return '';
  const days = Math.round((Date.parse(`${x.date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  return days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : days === 2 ? 'Due in 2 days' : '';
}
/** A deadline that has gone by with the card not done ('' when none has). */
export function overdueSince(c: Card, tree: Tree, today: string): string {
  return liveDates(c, tree).find((x) => !x.own && x.label !== 'Start date' && x.date < today)?.date ?? '';
}
export interface State {
  text: string;
  tone: '' | 'ok' | 'warn' | 'bad';
}
/** The one thing worth saying about a card in a list, the most pressing first. */
export function stateOf(c: Card, tree: Tree, today: string): State {
  const r = tree.roll(c.id);
  const owed: State = { text: `Balance ${kwachaShort(r.bal)}`, tone: 'bad' };
  if (!tree.kids(c.id).length) {
    if (c.done) return r.bal > 0 ? owed : { text: 'Done', tone: 'ok' };
    if (overdueSince(c, tree, today)) return { text: 'Overdue', tone: 'bad' };
    const bl = tree.blockers(c);
    const no = bl.find((b) => jobOf(b) === 'declined' || jobOf(b) === 'stuck');
    if (no) return { text: no, tone: 'bad' };
    const soon = dueSoon(c, tree, today);
    if (soon) return { text: soon + (bl.length ? ` +${bl.length}` : ''), tone: 'warn' };
    if (bl.length) return { text: bl[0]! + (bl.length > 1 ? ` +${bl.length - 1}` : ''), tone: 'warn' };
    if (r.bal > 0) return owed;
    return c.type === 'general' ? { text: 'To do', tone: '' } : { text: 'Ready', tone: 'ok' };
  }
  if (r.total > 0 && r.done === r.total) return r.bal > 0 ? owed : { text: 'All done', tone: 'ok' };
  return summary(
    [c.id, ...tree.walk(c.id)].map((k) => tree.byId.get(k)!),
    tree,
    today,
    r,
  );
}
/** The same for a whole event or project. */
export function planState(tree: Tree, today: string): State | null {
  const r = tree.total();
  if (!r.total) return null;
  if (r.done === r.total && r.bal <= 0) return { text: 'All done', tone: 'ok' };
  return summary(
    tree.walk().map((k) => tree.byId.get(k)!),
    tree,
    today,
    r,
  );
}
function summary(cards: Card[], tree: Tree, today: string, r: Roll): State {
  const seen = cards.filter((c) => tree.perm(c.id).see);
  const late = seen.filter((c) => overdueSince(c, tree, today)).length;
  if (late) return { text: `${late} overdue`, tone: 'bad' };
  const sort = seen.filter((c) => tree.blockers(c).length).length;
  // (Each card inside says what it is missing: the count is said quietly.)
  if (sort) return { text: `${sort} to sort out`, tone: '' };
  if (r.bal > 0) return { text: `Balance ${kwachaShort(r.bal)}`, tone: 'bad' };
  const todo = seen.filter((c) => c.type === 'general' && !c.done && !tree.kids(c.id).length).length;
  return todo ? { text: `${todo} to do`, tone: '' } : { text: 'Ready', tone: 'ok' };
}

export const kwachaShort = (v: number) => `K${Math.round(v).toLocaleString('en')}`;
export const span = (a: unknown, b: unknown) => (a || b ? `${a || '?'}–${b || '?'}` : '');
export function shortDate(s: unknown): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s ?? ''));
  return m
    ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 12)).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : '';
}

/** The short line under a card's name: the facts worth seeing without opening it. */
export function facts(c: Card, tree: Tree, nameShown: boolean): string[] {
  const d = c.d;
  const money = tree.moneyOn(c.id);
  let f: unknown[];
  switch (c.type) {
    case 'program':
      f = [span(tree.times(c).start, tree.times(c).end), d.translator ? d.language || 'Translator' : ''];
      break;
    case 'person':
      f = [d.duty, span(d.shiftStart, d.shiftEnd), d.meal ? 'Meal' : ''];
      break;
    case 'hire':
      f = [d.useDay ? `Use ${shortDate(d.useDay)}` : '', d.supplier];
      break;
    case 'purchase':
      f = [
        num(d.qty) ? `${num(d.qty)}${num(d.unit) && money ? ` × ${kwachaShort(num(d.unit))}` : ''}` : '',
        d.designOk ? 'Design approved' : '',
        d.collected ? 'Collected' : '',
      ];
      break;
    case 'works':
      f = [
        num(d.budget) && money ? `Ceiling ${kwachaShort(num(d.budget))}` : '',
        d.contractor,
        num(d.pct) ? `${Math.round(num(d.pct))}% built` : '',
      ];
      break;
    case 'advertising':
      f = [d.channel, shortDate(d.goDate), d.sent ? 'Sent out' : ''];
      break;
    case 'speaker':
      f = [d.origin, d.topic];
      break;
    case 'refreshments':
      f = [num(d.people) ? `${num(d.people)} people` : '', d.serveTime];
      break;
    case 'permit':
      f = [d.authority, d.pstatus];
      break;
    default: {
      const due = tree.valueOf(c, 'due');
      f = [due ? `Due ${shortDate(due)}` : ''];
    }
  }
  const P = named(c);
  if (P.length) {
    if (nameShown) {
      if (P.length > 1) f.push(`+${P.length - 1} helping`);
    } else f.unshift(P.length === 1 ? P[0]!.name : `${P[0]!.name} + ${P.length - 1}`);
  }
  const open = placesLeft(c);
  if (open) f.push(`${open} ${open === 1 ? 'place' : 'places'} open`);
  const list = listOf(c);
  if (list.length) f.push(`${list.filter((i) => i.done).length}/${list.length} ticked`);
  const cost = tree.cost(c);
  if (cost > 0) f.push(kwachaShort(cost));
  return f.filter((x): x is string => typeof x === 'string' && !!x);
}

/** Who is on a card, and as what. */
export function namesOn(c: Card): { name: string; key: string; role: string; personId: string | null }[] {
  const out: { name: string; key: string; role: string; personId: string | null }[] = [];
  const seen = new Set<string>();
  const add = (name: unknown, role: string, personId: string | null = null) => {
    const k = normName(String(name ?? ''));
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push({ name: String(name).trim(), key: k, role, personId });
  };
  named(c).forEach((p, i) =>
    add(p.name, i === 0 ? (c.type === 'program' ? 'Leading' : 'Responsible') : 'Helping', p.personId),
  );
  if (c.type === 'program') add(c.d.standIn, 'Stand-in');
  if (c.type === 'person') add(c.title, String(c.d.duty || 'Rota'), (c.d.personId as string) || null);
  if (c.type === 'speaker') add(c.title, 'Guest', (c.d.personId as string) || null);
  return out;
}

/** Transport needed on a card, and how much. */
export function transportOf(c: Card, money = true): { needed: boolean; amount: number } {
  const d = c.d;
  let r = { needed: c.transport, amount: 0 };
  if (c.type === 'person') r = { needed: r.needed || !!d.needsT, amount: d.needsT ? num(d.tAmt) : 0 };
  else if (c.type === 'speaker') r = { needed: r.needed || !!d.needsT, amount: d.needsT ? num(d.transport) : 0 };
  else if (c.type === 'hire') {
    const a = num(d.fuel) + num(d.transport);
    r = { needed: r.needed || a > 0, amount: a };
  }
  if (attendOn(c) && named(c).some((p) => p.needsT)) {
    r.needed = true;
    r.amount += peopleCost(c);
  }
  if (!money) r.amount = 0;
  return r;
}
