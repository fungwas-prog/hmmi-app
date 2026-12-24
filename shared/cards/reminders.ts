/** Reminders: the dates on cards coming up, and the message to send. Part of the Planner (see shared/cards.ts). */
import { type Card, CARD_TYPES } from './model.js';
import { firstName } from './names.js';
import { Tree, visible } from './tree.js';

export const ISO = /^\d{4}-\d\d-\d\d$/;
export interface CardDate {
  date: string;
  label: string;
  own?: boolean;
}
/** Every date on a card worth a reminder (the one set by hand first). */
export function cardDates(c: Card, tree: Tree): CardDate[] {
  const out: CardDate[] = [];
  if (ISO.test(String(c.d.remindOn ?? '')))
    out.push({ date: String(c.d.remindOn), label: String(c.d.remindNote ?? '').trim() || 'Reminder', own: true });
  for (const f of CARD_TYPES[c.type].fields) {
    const v = String(tree.valueOf(c, f.k) ?? '');
    if (f.t === 'date' && f.k !== 'submitted' && visible(c, f) && ISO.test(v)) out.push({ date: v, label: f.l });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
export type Bucket = 'overdue' | 'today' | 'week' | 'later';
export function bucketOf(date: string, today: string, weekOn: string): Bucket {
  return date < today ? 'overdue' : date === today ? 'today' : date <= weekOn ? 'week' : 'later';
}
/** The reminder message for WhatsApp or SMS. */
export function nudgeText(card: Card, plan: string, x: CardDate | null, name: string): string {
  let t = `Hello ${firstName(name)}. Reminder: ${card.title} (${plan})`;
  if (x) {
    t += `, ${x.own ? '' : `${x.label.toLowerCase()} `}${longDate(x.date)}`;
    if (x.own && x.label !== 'Reminder') t += `. ${x.label}`;
  }
  return `${t.replace(/[.]+$/, '')}.`;
}
export function longDate(s: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
  return m
    ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 12)).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : '';
}
/** A Zambian number as international digits for WhatsApp ("0977…" → "260977…"). */
export function waNumber(p: string | null | undefined): string {
  let d = String(p ?? '').replace(/\D/g, '');
  if (d.length === 10 && d[0] === '0') d = `260${d.slice(1)}`;
  return d.length >= 9 ? d : '';
}
