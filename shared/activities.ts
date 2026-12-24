/**
 * Activities: a one-off gathering ushers take attendance for (a brick piling, a
 * clean-up, an overnight prayer) besides the regular meetings in config/meetings.
 * Ushers add them at the door; each Planner event adds its own (id plan-<planId>),
 * kept in step with the plan's name, date and times. Attendance for an activity is
 * an ordinary service: <date>~<slug>.
 */
import { addDays, serviceNear, serviceOn, takesAttendance, type Meeting } from './attendance.js';

export interface Activity {
  id: string;
  name: string;
  slug: string;
  /** Church date it is held (when it starts). */
  date: string;
  startTime: string | null;
  endTime: string | null;
  /** The Planner event it comes from, if any. */
  planId: string | null;
  /** Who has which job at it (by person), for those at the door. */
  jobs?: Record<string, string>;
}

/** A slug for an activity's name: lower case, dashes, at most 40 characters. */
export function activitySlug(name: string): string {
  const s = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  // 'plan-' is kept for the Planner's own.
  return (s.startsWith('plan-') ? `a-${s}` : s) || 'activity';
}

/** An usher's activity: one per name per day. */
export const activityId = (date: string, slug: string) => `${date}~${slug}`;
/** A Planner event's activity. */
export const planActivityId = (planId: string) => `plan-${planId}`;

/** Runs past midnight (an overnight), e.g. 19:00 to 05:00. */
export const overnight = (a: Pick<Activity, 'startTime' | 'endTime'>) =>
  !!a.startTime && !!a.endTime && a.endTime < a.startTime;

/** Activities to take attendance for today: today's, and last night's if it runs past midnight. */
export function activitiesFor(list: readonly Activity[], today: string): Activity[] {
  const yesterday = addDays(today, -1);
  return list
    .filter((a) => a.date === today || (a.date === yesterday && overnight(a)))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''));
}

/**
 * What was held on a date: the regular service, else the programme scheduled for it (last
 * night's, if it ran past midnight). '' when there was neither: the app then asks its name.
 */
export function programmeOn(
  meetings: readonly Pick<Meeting, 'name' | 'days' | 'label' | 'attendance'>[],
  list: readonly Activity[],
  date: string,
): string {
  const service = serviceOn(meetings.filter(takesAttendance), date);
  return service?.name ?? activitiesFor(list, date)[0]?.name.slice(0, 60) ?? '';
}

/** The latest gathering up to a date: that day's, else the last regular service before it. */
export function lastGathering(
  meetings: readonly Pick<Meeting, 'name' | 'days' | 'label' | 'attendance'>[],
  date: string,
): { name: string; date: string } | null {
  const held = meetings.filter(takesAttendance);
  const on = serviceOn(held, date);
  if (on) return { name: on.name, date };
  const before = serviceNear(held, date, -1);
  return before ? { name: before.meeting.name, date: before.date } : null;
}

/** An activity as a meeting (held on its own date). */
export const asMeeting = (a: Activity): Meeting => ({ name: a.name, slug: a.slug, days: [] });

/** How an activity reads in a list: "Brick Piling · 09:00–16:00". */
export function activityLabel(a: Pick<Activity, 'name' | 'startTime' | 'endTime'>): string {
  const t = a.startTime ? ` · ${a.startTime}${a.endTime ? `–${a.endTime}` : ''}` : '';
  return `${a.name}${t}`;
}

export function toActivity(id: string, d: Record<string, unknown>): Activity {
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    id,
    name: String(d.name ?? ''),
    slug: String(d.slug ?? ''),
    date: String(d.date ?? ''),
    startTime: s(d.startTime),
    endTime: s(d.endTime),
    planId: s(d.planId),
    jobs:
      d.jobs && typeof d.jobs === 'object'
        ? Object.fromEntries(Object.entries(d.jobs as object).filter(([, v]) => typeof v === 'string' && v))
        : {},
  };
}
