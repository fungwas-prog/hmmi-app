/** People and a card: what they answered, who has a job at the door, places to take, a list inside a card, and how each person’s jobs are going. Part of the Planner (see shared/cards.ts). */
import { type Card, hasPeople, num } from './model.js';
import { firstName, normName } from './names.js';
import { longDate } from './reminders.js';
import { liveDates, namesOn, overdueSince } from './sort.js';
import { attendOn, Tree } from './tree.js';

/** What this person answered on a card about coming; null when the card does not ask them. */
export function answerOf(c: Card, personId: string): string | null {
  if (!hasPeople(c.type)) return c.d.personId === personId ? String(c.d.confirmed ?? '') : null;
  const p = attendOn(c) ? c.people.find((x) => x.personId === personId) : undefined;
  return p ? p.confirmed : null;
}

/** What this person said about taking a card on (not about being there); null when it is not theirs to say. */
export function takeOf(c: Card, personId: string): string | null {
  // Only where whoever keeps the card asked for an answer first (most jobs are agreed face to face).
  if (!hasPeople(c.type) || attendOn(c) || c.d.askFirst !== true) return null;
  return c.people.find((x) => x.personId === personId)?.confirmed ?? null;
}

// ---- Who has a job at an event, for those at the door -----------------------------------------

/** Each person on the roll with a card still to do, and what it is (job names only, never costs). */
export function doorJobs(tree: Tree): Record<string, string> {
  const by: Record<string, string[]> = {};
  for (const id of tree.walk()) {
    const c = tree.byId.get(id)!;
    if (c.done) continue;
    for (const x of namesOn(c)) {
      if (!x.personId || x.role === 'Stand-in') continue;
      const what = hasPeople(c.type) ? c.title : (tree.path(id).at(-1)?.title ?? c.title);
      const mine = (by[x.personId] ??= []);
      if (!mine.includes(what)) mine.push(what);
    }
  }
  return Object.fromEntries(
    Object.entries(by)
      .slice(0, 80)
      .map(([k, v]) => [k, v.join('; ').slice(0, 80)]),
  );
}

// ---- Places people can take on a card ("we need 4 to cook") -----------------------------------

/** How many more people the card asks for (0 when it asks for none, or is full or done). */
export function placesLeft(c: Card): number {
  if (c.done || !hasPeople(c.type)) return 0;
  // (Someone on the roll counts even where their name cannot be read by the person looking.)
  const on = c.people.filter((p) => p.personId || normName(p.name)).length;
  return Math.max(0, Math.floor(num(c.d.need)) - on);
}
/** A message to pass round: what is needed, when, and how to take a place. */
export function wantedText(c: Card, plan: { title: string; date: string | null }, left: number): string {
  return [
    `We need ${left} more ${left === 1 ? 'person' : 'people'} for ${c.title} at ${plan.title}${
      plan.date ? ` (${longDate(plan.date)})` : ''
    }.`,
    'To take a place: open the HMMI app, go to Planner, and tap “Take a place” under Help wanted. Or reply to this message. – HMMI',
  ].join('\n');
}

// ---- A short list inside a card (things to pack, steps to take) -------------------------------

export interface ListItem {
  t: string;
  done: boolean;
}
/** The card's list: kept as lines of text, "[x] " before one that is ticked. */
export function listOf(c: Pick<Card, 'd'>): ListItem[] {
  return String(c.d.list ?? '')
    .split('\n')
    .map((l) => ({ done: l.startsWith('[x] '), t: l.replace(/^\[[x ]\] /, '').trim() }))
    .filter((i) => i.t);
}
export const listText = (items: ListItem[]) =>
  items
    .filter((i) => i.t.trim())
    .slice(0, 40)
    .map((i) => `${i.done ? '[x]' : '[ ]'} ${i.t.trim().slice(0, 120)}`)
    .join('\n');

// ---- Checking how each person's jobs are going ------------------------------------------------

export interface Owner {
  key: string;
  name: string;
  personId: string | null;
  jobs: { id: string; title: string; due: string; late: boolean; stuck: boolean }[];
}
/** Everyone with a card still to do, and their cards (the soonest first). */
export function owners(tree: Tree, today: string): Owner[] {
  const by = new Map<string, Owner>();
  for (const id of tree.walk()) {
    const c = tree.byId.get(id)!;
    if (c.done || !tree.perm(id).see) continue;
    for (const x of namesOn(c)) {
      if (x.role === 'Stand-in' || x.role === 'Helping') continue;
      // A speaker or person card not yet given to anyone ("Guest speaker") is nobody to ask.
      if (!hasPeople(c.type) && !x.personId && !c.d.phone) continue;
      const key = x.personId ?? x.key;
      const o = by.get(key) ?? { key, name: x.name, personId: x.personId, jobs: [] };
      const late = overdueSince(c, tree, today);
      o.jobs.push({
        id,
        title: hasPeople(c.type) ? c.title : (tree.path(id).at(-1)?.title ?? c.title),
        due: late || (liveDates(c, tree).find((d) => !d.own && d.date >= today)?.date ?? ''),
        late: !!late,
        stuck: !!c.d.stuck,
      });
      by.set(key, o);
    }
  }
  return [...by.values()]
    .map((o) => ({ ...o, jobs: o.jobs.sort((a, b) => (a.due || '9').localeCompare(b.due || '9')) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
/** One message asking how a person's jobs are going. */
export function checkText(o: Pick<Owner, 'name' | 'jobs'>, plan: { title: string; date: string | null }): string {
  return [
    `Hello ${firstName(o.name)}. A quick check on your ${o.jobs.length === 1 ? 'job' : 'jobs'} for ${plan.title}${
      plan.date ? ` (${longDate(plan.date)})` : ''
    }:`,
    ...o.jobs.map((j) => `• ${j.title}${j.due ? `, ${j.late ? 'was due' : 'due'} ${longDate(j.due)}` : ''}`),
    '',
    'Is it on track? Please reply “On track”, or “Stuck” and what is in the way. – HMMI',
  ].join('\n');
}
