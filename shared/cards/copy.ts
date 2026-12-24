/** An event copied for next time. Part of the Planner (see shared/cards.ts). */
import type { Card, Values } from './model.js';
import { listOf, listText } from './people.js';
import { ISO } from './reminders.js';

const ONCE = ['startedAt', 'took', 'runNote', 'stuck', 'stuckNote', 'sent', 'collected', 'confirmed', 'designOk'];
/** A card as it starts again in a copy: nothing done, said or paid; its dates moved by `days`. */
export function freshCopy(c: Card, days: number): Card {
  const move = (v: unknown) => (typeof v === 'string' && ISO.test(v) ? shiftDate(v, days) : v);
  const d: Values = {};
  for (const [k, v] of Object.entries(c.d)) if (!ONCE.includes(k)) d[k] = move(v) as Values[string];
  if (d.list) d.list = listText(listOf({ d }).map((i) => ({ ...i, done: false })));
  // What was learned stays as it was written, marked as from last time.
  const review = !!c.d.review;
  if (review) d.last = true;
  return {
    ...c,
    d,
    people: c.people.map((p) => ({ ...p, confirmed: '' })),
    done: review,
    started: false,
    doneTime: null,
    paid: 0,
    due: c.due ? shiftDate(c.due, days) : null,
    requestId: null,
    status: null,
  };
}
function shiftDate(d: string, days: number): string {
  return new Date(Date.parse(`${d}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}
