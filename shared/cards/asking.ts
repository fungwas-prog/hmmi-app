/** A person’s own jobs, and asking everyone on an event whether they are coming. Part of the Planner (see shared/cards.ts). */
import { hasPeople } from './model.js';
import { firstName, normName } from './names.js';
import { answerOf } from './people.js';
import { liveDates, namesOn, overdueSince } from './sort.js';
import { attendOn, named, Tree } from './tree.js';

/** One of a person's own cards, as Home and the morning reminder show it. */
export interface MyJob {
  title: string;
  plan: string;
  /** Asked whether they will be there, and not yet answered. */
  ask: boolean;
  /** A date that has gone by ('' when none has). */
  late: string;
  /** Its next date, or the event's. */
  next: string;
}
export function jobsOf(
  tree: Tree,
  plan: { title: string; kind: string; date: string },
  personId: string,
  today: string,
): MyJob[] {
  return tree.cards
    .filter((c) => !c.done && tree.perm(c.id).see && namesOn(c).some((x) => x.personId === personId))
    .map((c) => {
      const said = answerOf(c, personId);
      return {
        title: hasPeople(c.type) ? c.title : (tree.path(c.id).at(-1)?.title ?? c.title),
        plan: plan.title,
        ask: said === '' || said === 'Awaiting reply',
        late: overdueSince(c, tree, today),
        next: liveDates(c, tree).find((x) => x.date >= today)?.date ?? (plan.kind === 'event' ? plan.date : ''),
      };
    });
}

export interface AskJob {
  id: string;
  /** What they are down for, with its time. */
  text: string;
  /** What they said; null when the card does not ask. */
  said: string | null;
}
export interface Ask {
  key: string;
  name: string;
  personId: string | null;
  jobs: AskJob[];
  /** Cards they have not yet said yes or no to. */
  open: number;
}
/** Everyone on the cards of an event who is asked to be there, with all their jobs together. */
export function asks(tree: Tree): Ask[] {
  const by = new Map<string, Ask>();
  // Typed by name on one card and chosen from the roll on another: the same person.
  const ids = new Map(
    tree.cards.flatMap((c) => namesOn(c).flatMap((x) => (x.personId ? [[x.key, x.personId] as const] : []))),
  );
  for (const id of tree.walk()) {
    const c = tree.byId.get(id)!;
    if (c.done || !tree.perm(id).see) continue;
    const up = tree.path(id).at(-1)?.title ?? '';
    for (const x of namesOn(c)) {
      // The person taking it if the first is away is not asked to be there for it.
      if (x.role === 'Stand-in') continue;
      const own = !hasPeople(c.type);
      const said = own
        ? String(c.d.confirmed ?? '')
        : attendOn(c)
          ? (named(c).find((p) => normName(p.name) === x.key)?.confirmed ?? '')
          : null;
      const t = c.type === 'program' ? tree.times(c) : { start: String(c.d.shiftStart ?? ''), end: '' };
      const what = own ? [up, c.d.duty || c.d.topic].filter(Boolean).join(': ') || x.role : c.title;
      const personId = x.personId ?? ids.get(x.key) ?? null;
      const key = personId ?? x.key;
      const a = by.get(key) ?? { key, name: x.name, personId, jobs: [], open: 0 };
      a.jobs.push({
        id,
        said,
        text: [what, t.start && (t.end ? `${t.start}–${t.end}` : t.start), x.role === 'Helping' ? 'helping' : '']
          .filter(Boolean)
          .join(', '),
      });
      if (said === '' || said === 'Awaiting reply') a.open++;
      by.set(key, a);
    }
  }
  return [...by.values()]
    .filter((a) => a.jobs.some((j) => j.said !== null))
    .sort((a, b) => a.name.localeCompare(b.name));
}
/** One message for all of a person's jobs. */
export function askText(
  a: Pick<Ask, 'name' | 'jobs'>,
  plan: { title: string; date: string; startTime: string | null; location: string | null },
): string {
  const day = /^\d{4}-\d\d-\d\d$/.test(plan.date)
    ? new Date(`${plan.date}T12:00:00Z`).toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      })
    : '';
  const when = [day && `on ${day}`, plan.startTime && `at ${plan.startTime}`].filter(Boolean).join(' ');
  return [
    `Hello ${firstName(a.name)}. You are down to help with ${plan.title}${when ? ` ${when}` : ''}${plan.location ? ` (${plan.location})` : ''}:`,
    ...a.jobs.map((j) => `• ${j.text}`),
    '',
    'Will you be there? Please reply Yes or No. – HMMI',
  ].join('\n');
}
