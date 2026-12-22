/**
 * Services and attendance. Keep in step with match /attendance in firestore.rules.
 *
 * A service is a meeting on a date. Its id is "<date>~<meeting slug>", e.g.
 * 2026-12-12~sabbath-service. An attendance record's id is "<serviceId>_<personId>",
 * so two ushers ticking the same person write the same record.
 */

import type { IconName } from './icons.js';

export type AttendanceState = 'present' | 'absent' | 'away';

/** Away reasons, as in Version 55. */
export const AWAY_REASONS = ['Sick', 'Out of town', 'Funeral', 'Work/School', 'Other'] as const;
export type AwayReason = (typeof AWAY_REASONS)[number];
export const AWAY_ICONS = {
  Sick: 'sick',
  'Out of town': 'travel',
  Funeral: 'funeral',
  'Work/School': 'work',
  Other: 'notes',
} as const satisfies Record<AwayReason, IconName>;

export interface Meeting {
  name: string;
  slug: string;
  /** Days of the week it is held, 0 = Sunday. Empty: any day (department meetings). */
  days: number[];
  /** Extra wording for the day, e.g. "1st" for the first Saturday of the month. */
  label?: string;
  /** No longer held: kept for past records, left out of Check-In. */
  hidden?: boolean;
  /** Whether people are checked in to it. Not set: worked out from its name (takesAttendance). */
  attendance?: boolean;
}

/**
 * Whether a meeting has a Check-In. A radio programme has nobody to check in, and who
 * comes for personal prayer or counselling is private. The Admin's own choice comes first.
 */
export const takesAttendance = (m: { name: string; attendance?: boolean }) =>
  m.attendance ?? !/\b(radio|broadcast|counsell?ing)\b/i.test(m.name);

/** The meetings Version 55 ships with. An Admin can change them in config/meetings. */
export const DEFAULT_MEETINGS: Meeting[] = [
  { name: 'Sabbath Service', slug: 'sabbath-service', days: [6] },
  { name: 'Midweek Service', slug: 'midweek-service', days: [3] },
  { name: 'Holy Communion', slug: 'holy-communion', days: [6], label: '1st' },
];

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'meeting'
  );
}

export const serviceId = (date: string, meetingSlug: string) => `${date}~${meetingSlug}`;
export const attendanceId = (svcId: string, personId: string) => `${svcId}_${personId}`;

/** The church's time zone. Dates and the attendance window are worked out in it. */
export const CHURCH_TZ = 'Africa/Lusaka';
const TZ_OFFSET_MS = 2 * 3_600_000; // Lusaka is UTC+2 all year (no daylight saving).

/** Today's date in the church's time zone, as YYYY-MM-DD. */
export function churchDate(nowMs: number): string {
  return new Date(nowMs + TZ_OFFSET_MS).toISOString().slice(0, 10);
}

/** Day of the week (0 = Sunday) of a YYYY-MM-DD date. */
export function weekday(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whether a meeting can be checked in to on a date (meetings with no days: any day). */
export function heldOn(meeting: Meeting, date: string): boolean {
  return meeting.days.length === 0 || meeting.days.includes(weekday(date));
}

/**
 * The regular service on a date, or null. One held every week comes before one held
 * only on some of those days (Holy Communion, "1st" Saturday).
 */
export function serviceOn<M extends Pick<Meeting, 'days' | 'label'>>(meetings: M[], date: string): M | null {
  const held = meetings.filter((m) => m.days.includes(weekday(date)));
  return held.find((m) => !m.label) ?? held[0] ?? null;
}

/**
 * The right service for a date when the one written down is not held that day (Midweek
 * Service on a Saturday: the Sabbath Service). Null when it is right, or there is no telling.
 */
export function serviceFix<M extends Pick<Meeting, 'name' | 'days' | 'label' | 'attendance'>>(
  meetings: M[],
  service: string | null | undefined,
  date: string,
): string | null {
  const m = meetings.find((x) => x.name === service);
  if (!m || !m.days.length || m.days.includes(weekday(date))) return null;
  return serviceOn(meetings.filter(takesAttendance), date)?.name ?? null;
}

/** The next regular service after a date (+1), or the last one before it (-1). */
export function serviceNear<M extends Pick<Meeting, 'days' | 'label'>>(
  meetings: M[],
  date: string,
  step: 1 | -1,
): { meeting: M; date: string } | null {
  for (let i = 1; i <= 7; i++) {
    const d = addDays(date, i * step);
    const meeting = serviceOn(meetings, d);
    if (meeting) return { meeting, date: d };
  }
  return null;
}

/**
 * Ushers record attendance from the start of the day before the service until
 * the end of the day after it (church time). Elders can change it at any time.
 */
export function inAttendanceWindow(serviceDate: string, nowMs: number): boolean {
  const dayStart = Date.parse(`${serviceDate}T00:00:00Z`) - TZ_OFFSET_MS;
  return nowMs > dayStart - 86_400_000 && nowMs < dayStart + 2 * 86_400_000;
}

/** "HH:MM" in church time. */
export function churchTime(ms: number): string {
  return new Date(ms + TZ_OFFSET_MS).toISOString().slice(11, 16);
}

/** Start (Sunday) of the week containing a date, as in Version 55. */
export function weekStart(date: string): string {
  return addDays(date, -weekday(date));
}

export type Flag = 'visitor' | 'green' | 'orange' | 'red';

/**
 * Version 55's colour flags. lastSeen = the latest date the person was present
 * before this week (any meeting).
 *  - visitor: grey
 *  - present last week: green
 *  - present in the 4 weeks before this week: orange ("Missed recently")
 *  - otherwise: red ("Needs a visit")
 */
export function flagFor(isVisitor: boolean, lastSeen: string | null, today: string): Flag {
  if (isVisitor) return 'visitor';
  if (!lastSeen) return 'red';
  const ws = weekStart(today);
  if (lastSeen >= addDays(ws, -7)) return 'green';
  if (lastSeen >= addDays(ws, -28)) return 'orange';
  return 'red';
}

/** Week of the year, weeks starting Sunday, as Version 55 numbers them. */
export function weekNum(date: string): number {
  const d = new Date(`${date}T12:00:00Z`);
  const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1, 12));
  return Math.floor(((d.getTime() - jan1.getTime()) / 86_400_000 + jan1.getUTCDay()) / 7) + 1;
}
