/**
 * Cell meetings: small groups by area. Each cell has a moderator (and an assistant), its own
 * meeting day, a rota of homes that host it in turn, and its own attendance. A cell's record
 * carries its members' names, so its moderator (who cannot read the church roll) sees them.
 *
 *   cells/{cellId}                   the cell: who is in it, who leads, where it meets next
 *   cells/{cellId}/meetings/{date}   one meeting: who came, visitors, prayer requests
 */
import { addDays } from './attendance.js';
import type { SermonNote } from './library.js';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

export interface CellPerson {
  /** A person on the roll (their id), or a name typed by the moderator ("x-…"). */
  id: string;
  name: string;
}
export interface CellLeader extends CellPerson {
  role: 'Moderator' | 'Assistant';
}
export interface Cell {
  id: string;
  name: string;
  area: string;
  /** The day it meets: 0 = Sunday … 6 = Saturday. */
  day: number;
  /** "18:00", or '' where not set. */
  time: string;
  leaders: CellLeader[];
  members: CellPerson[];
  /** The homes that host it, in turn. */
  hosts: string[];
  /** What the moderator has said of the next meeting (its date, whose home, how to find it). */
  next: { date: string; host: string; place: string } | null;
  active: boolean;
}
export interface CellMeeting {
  /** The day it was held ("2027-01-07"): also its id. */
  date: string;
  host: string;
  place: string;
  /** Ids of the members who came. */
  present: string[];
  visitors: string[];
  prayer: string;
  note: string;
  /** The moderator has sent it in as the week's report. */
  reported: boolean;
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const people = (v: unknown): CellPerson[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map((x) => ({ id: s(x.id), name: s(x.name) }))
        .filter((x) => x.id && x.name)
    : [];
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

export function toCell(id: string, d: Record<string, unknown>): Cell {
  const n = d.next as Record<string, unknown> | null | undefined;
  return {
    id,
    name: s(d.name),
    area: s(d.area),
    day: typeof d.day === 'number' && d.day >= 0 && d.day <= 6 ? d.day : 3,
    time: /^\d\d:\d\d$/.test(s(d.time)) ? s(d.time) : '',
    leaders: (Array.isArray(d.leaders) ? (d.leaders as Record<string, unknown>[]) : [])
      .map((x) => ({
        id: s(x?.id),
        name: s(x?.name),
        role: x?.role === 'Assistant' ? ('Assistant' as const) : ('Moderator' as const),
      }))
      .filter((x) => x.id && x.name),
    members: people(d.members),
    hosts: strings(d.hosts),
    next: n && /^\d{4}-\d\d-\d\d$/.test(s(n.date)) ? { date: s(n.date), host: s(n.host), place: s(n.place) } : null,
    active: d.active !== false,
  };
}
export function toMeeting(id: string, d: Record<string, unknown>): CellMeeting {
  return {
    date: id,
    host: s(d.host),
    place: s(d.place),
    present: strings(d.present),
    visitors: strings(d.visitors),
    prayer: s(d.prayer),
    note: s(d.note),
    reported: d.reported === true,
  };
}

/** What is stored for a cell (the ids again in lists of their own, for the database to check). */
export function cellFields(c: Omit<Cell, 'id'>): Record<string, unknown> {
  return {
    name: c.name.trim().slice(0, 80),
    area: c.area.trim().slice(0, 120),
    day: c.day,
    time: c.time || null,
    leaders: c.leaders.slice(0, 4),
    leaderIds: c.leaders.slice(0, 4).map((l) => l.id),
    members: c.members.slice(0, 200),
    memberIds: c.members.slice(0, 200).map((m) => m.id),
    hosts: c.hosts.slice(0, 60),
    next: c.next,
    active: c.active,
  };
}

/** The next day it meets, from `today` on (today itself when it meets today). */
export function nextMeetingDate(day: number, today: string): string {
  const now = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addDays(today, (day - now + 7) % 7);
}
/** The day it last met (today when it meets today): the meeting a moderator is most likely recording. */
export function lastMeetingDate(day: number, today: string): string {
  const now = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addDays(today, -((now - day + 7) % 7));
}

/** Whose home is next in turn: the one after the home it last met at (the first, with none before). */
export function nextHost(hosts: readonly string[], last: string): string {
  if (!hosts.length) return '';
  const at = hosts.findIndex((h) => h.trim().toLowerCase() === last.trim().toLowerCase());
  return hosts[(at + 1) % hosts.length]!;
}

/** Where and when it meets next: what the moderator said, while that is still ahead; else worked out. */
export function upcoming(
  c: Cell,
  meetings: readonly CellMeeting[],
  today: string,
): { date: string; host: string; place: string } {
  if (c.next && c.next.date >= today) return c.next;
  const date = nextMeetingDate(c.day, today);
  const held = [...meetings].filter((m) => m.date < date).sort((a, b) => b.date.localeCompare(a.date))[0];
  return { date, host: nextHost(c.hosts, held?.host ?? ''), place: '' };
}

/** How many meetings in a row, the latest first, this member was not at (of those recorded). */
export function missedInARow(meetings: readonly CellMeeting[], personId: string): number {
  let n = 0;
  for (const m of [...meetings].sort((a, b) => b.date.localeCompare(a.date))) {
    if (m.present.includes(personId)) break;
    n++;
  }
  return n;
}

/** One line on a meeting: "12 of 18 came · 2 visitors". */
export function meetingLine(m: CellMeeting, members: number): string {
  return [
    `${m.present.length} of ${members} came`,
    m.visitors.length ? `${m.visitors.length} ${m.visitors.length === 1 ? 'visitor' : 'visitors'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Whether a cell is behind: it has met no day it should have in the last two weeks. */
export function behind(c: Cell, meetings: readonly CellMeeting[], today: string): boolean {
  if (!c.active) return false;
  const since = addDays(today, -14);
  return !meetings.some((m) => m.date >= since);
}

// ---- The week's lesson ------------------------------------------------------------------------
//
//   cellLessons/{week}                the study for a week (its Sunday): everyone, once the week begins
//   cellLessons/{week}/leader/notes   notes for the moderators, who also see the weeks ahead
//   cellLeaders/{personId}            who leads a cell (kept by the Elders with each cell's leaders)

export interface CellLesson {
  /** The Sunday the week begins on ("2027-01-03"): also its id. */
  week: string;
  title: string;
  readings: string;
  /** The lesson in a sentence or two. */
  bigIdea: string;
  /** Questions to talk over, one a line. */
  points: string;
  prayerPoints: string;
  /** The study itself. */
  study: string;
}

/** The Sunday a date's week begins on. */
export function lessonWeek(date: string): string {
  return addDays(date, -new Date(`${date}T12:00:00Z`).getUTCDay());
}

export function toLesson(id: string, d: Record<string, unknown>): CellLesson {
  return {
    week: id,
    title: s(d.title),
    readings: s(d.readings),
    bigIdea: s(d.bigIdea),
    points: s(d.points),
    prayerPoints: s(d.prayerPoints),
    study: s(d.study),
  };
}
export function lessonFields(l: CellLesson): Record<string, unknown> {
  return {
    week: l.week,
    title: l.title.trim().slice(0, 160),
    readings: l.readings.trim().slice(0, 400),
    bigIdea: l.bigIdea.trim().slice(0, 600),
    points: l.points.trim().slice(0, 3000),
    prayerPoints: l.prayerPoints.trim().slice(0, 1500),
    study: l.study.trim().slice(0, 20000),
  };
}

/** The lesson as the study reader takes it (with the notes for moderators after it, for those who have them). */
export function lessonNote(l: CellLesson, leaderNotes = ''): SermonNote {
  const notes = [l.study, leaderNotes.trim() ? `## For the moderator\n${leaderNotes.trim()}` : '']
    .filter(Boolean)
    .join('\n\n');
  return {
    id: `cell-${l.week}`,
    date: l.week,
    service: 'Cell meeting',
    sermonTitle: l.title || 'This week’s lesson',
    preacher: null,
    readings: l.readings || null,
    bigIdea: l.bigIdea || null,
    takeaways: l.points || null,
    prayerPoints: l.prayerPoints || null,
    notes: notes || null,
    leadersOnly: false,
  };
}

/** The cells' week in one look, for the Elders. */
export interface CellWeek {
  cell: Cell;
  /** Its meeting in the seven days to today, if one is recorded. */
  meeting: CellMeeting | null;
  behind: boolean;
}
export function cellsWeek(cells: readonly Cell[], meetings: Record<string, CellMeeting[]>, today: string): CellWeek[] {
  const since = addDays(today, -6);
  return cells
    .filter((c) => c.active)
    .map((c) => {
      const list = meetings[c.id] ?? [];
      return {
        cell: c,
        meeting: list.find((m) => m.date >= since && m.date <= today) ?? null,
        behind: behind(c, list, today),
      };
    });
}
