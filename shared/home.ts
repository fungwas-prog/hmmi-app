/** What Home shows when: Sabbath greetings and what is current or coming up. */
import { addDays, weekday } from './attendance.js';

/** True if the date is the last Saturday of its month (prayer and fasting, as in Version 55). */
export function isLastSabbath(date: string): boolean {
  return weekday(date) === 6 && addDays(date, 7).slice(5, 7) !== date.slice(5, 7);
}

/** The greeting line for the day: Sabbath, its eve, or nothing special. */
export function sabbathLine(date: string): string | null {
  const d = weekday(date);
  if (d === 6) return 'Happy Sabbath! 🙏';
  if (d === 5) return 'The Sabbath begins at sunset. Have a blessed Sabbath.';
  return null;
}

/** The prayer-and-fasting reminder, today or tomorrow. */
export function fastingLine(date: string): string | null {
  if (isLastSabbath(date)) return 'Today is the last Sabbath of the month — a day of prayer and fasting.';
  if (isLastSabbath(addDays(date, 1))) return 'Tomorrow is the last Sabbath of the month — prayer and fasting.';
  return null;
}

export interface Dated {
  date: string;
  endDate?: string | null;
}

/** Events that have not ended, within the next `days`, soonest first. */
export function upcoming<T extends Dated>(items: T[], today: string, days = 60): T[] {
  const until = addDays(today, days);
  return items
    .filter((e) => (e.endDate ?? e.date) >= today && e.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface Shown {
  showFrom?: string | null;
  showUntil?: string | null;
  eventDate?: string | null;
}

/** Announcements to show today: inside their dates, or with an event still to come. */
export function current<T extends Shown>(items: T[], today: string): T[] {
  return items.filter((a) => {
    const from = a.showFrom ?? '0000-00-00';
    const until = a.showUntil ?? a.eventDate ?? '9999-12-31';
    return from <= today && until >= today;
  });
}

/**
 * The service notes to show: for each service, its latest notes, from the week up to
 * the newest notes (so a Board meeting does not hide last Sabbath's sermon). Newest first.
 */
export function latestNotes<T extends { date: string; service?: string }>(notes: T[], today: string): T[] {
  const past = notes.filter((n) => n.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  if (!past.length) return [];
  const since = addDays(past[0]!.date, -7);
  const seen = new Set<string>();
  return past.filter((n) => {
    const key = n.service ?? '';
    if (n.date < since || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
