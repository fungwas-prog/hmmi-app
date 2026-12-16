/** Birthdays on Home: day and month only (never the year). */
import { callName } from './duplicates.js';
import { addDays } from './attendance.js';

export interface Birthday {
  personId: string;
  name: string;
  /** "MM-DD". */
  md: string;
}

/** "MM-DD" from a date of birth ("YYYY-MM-DD"), or null. */
export function monthDay(birthDate: string | null | undefined): string | null {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(birthDate ?? '');
  return m ? `${m[1]}-${m[2]}` : null;
}

/** Birthdays from today to `days` ahead, soonest first, with how many days away (0 = today). */
export function upcomingBirthdays(list: Birthday[], today: string, days = 7): (Birthday & { inDays: number })[] {
  const out: (Birthday & { inDays: number })[] = [];
  for (let i = 0; i <= days; i++) {
    const md = addDays(today, i).slice(5);
    // 29 February is celebrated on 28 February in other years.
    const leap = md === '02-28' && addDays(today, i + 1).slice(5) === '03-01';
    for (const b of list) if (b.md === md || (leap && b.md === '02-29')) out.push({ ...b, inDays: i });
  }
  return out;
}

export const greeting = (name: string) =>
  `Happy birthday ${callName(name)}! 🎂 The HMMI family thanks God for you and prays that this new year of your life is filled with His grace, peace and blessings. 🙏`;
