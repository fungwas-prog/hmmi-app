/** The duty rota: who serves at each service. Home's Today card shows the next one. */
import { addDays, heldOn, serviceId, type Meeting } from './attendance.js';

export const DUTY_ROLES = [
  'Preacher',
  'Worship leader',
  'Opening prayer',
  'Scripture reading',
  'Ushers',
  'Deacons',
  'Sound & media',
  'Announcements',
];

export interface NextService {
  id: string;
  date: string;
  meeting: Meeting;
}

/** Today's service, or the next one within a week (meetings held on set days only). */
export function nextServices(meetings: readonly Meeting[], today: string, days = 7): NextService[] {
  const fixed = meetings.filter((m) => !m.hidden && m.days.length);
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const held = fixed.filter((m) => heldOn(m, date));
    if (held.length) return held.map((m) => ({ id: serviceId(date, m.slug), date, meeting: m }));
  }
  return [];
}

/** Duties in the usual order, then any others; empty ones left out. */
export function dutyList(duties: Record<string, string>): [string, string][] {
  const known = DUTY_ROLES.filter((r) => duties[r]?.trim());
  const other = Object.keys(duties)
    .filter((r) => !DUTY_ROLES.includes(r) && duties[r]?.trim())
    .sort();
  return [...known, ...other].map((r) => [r, duties[r]!.trim()]);
}

/** The duties a person has, found by their first name (as names are typed). */
export function myDuties(duties: Record<string, string>, name: string): string[] {
  const first = name.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (first.length < 2) return [];
  return dutyList(duties)
    .filter(([, names]) =>
      names
        .toLowerCase()
        .split(/[\s,&/]+/)
        .includes(first),
    )
    .map(([r]) => r);
}
