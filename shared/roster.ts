/** The volunteer roster (Version 55's People & roles): who serves in which department, and when. */
import { addDays } from './attendance.js';
import type { Role } from './roles.js';

export const ROSTER_ROLES = [
  'Ex-Official',
  'Chair',
  'Vice Chair',
  'Secretary',
  'Treasurer',
  'Committee Member',
  'Member',
];

export interface RosterEntry {
  id: string;
  personId: string;
  deptId: string;
  role: string | null;
  active: boolean;
  start: string | null;
  end: string | null;
  notes: string | null;
}

export type TermState = 'current' | 'upcoming' | 'ended';

export function termState(e: RosterEntry, today: string): TermState {
  if (!e.active || (e.end && e.end < today)) return 'ended';
  if (e.start && e.start > today) return 'upcoming';
  return 'current';
}

/** Current roles whose end date falls within the next `days`. */
export function endingSoon(entries: RosterEntry[], today: string, days = 30): RosterEntry[] {
  const until = addDays(today, days);
  return entries
    .filter((e) => termState(e, today) === 'current' && e.end && e.end <= until)
    .sort((a, b) => a.end!.localeCompare(b.end!));
}

/**
 * The app role a place on the roster calls for (Version 55's rules): Ushers → Usher,
 * Deacons → Deacon, Visitation → Care team, Finance (or the role Treasurer) → Treasurer,
 * Elders → Elder. Null where the roster gives no app role.
 */
export function appRoleFor(deptName: string, role: string | null): Role | null {
  const d = deptName.toLowerCase();
  if (/usher/.test(d)) return 'usher';
  if (/deacon/.test(d)) return 'deacon';
  if (/visitation/.test(d)) return 'care';
  if (/finance/.test(d) || /treasurer/i.test(role ?? '')) return 'treasurer';
  if (/elder/.test(d)) return 'elder';
  return null;
}
