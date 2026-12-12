/**
 * The Sheet's other tabs for 2.0's Home screen: service notes (sermon, preacher,
 * readings, prayer points), events (SCHEDULING), announcements, departments and
 * the volunteer roster. A pure plan; Version 55's ids are kept, so re-running is safe.
 */
import { serviceId, slugify } from '../../shared/attendance.js';
import { ymd, type Sheet } from './migrate.js';

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const opt = (v: unknown) => str(v) || null;
const yes = (v: unknown) => /^(true|yes|1)$/i.test(str(v));

/** A time cell (Date from Excel, "06:00:00" or "6:00") as HH:MM, or null. */
export function hhmm(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(11, 16);
  const m = /^(\d{1,2}):(\d{2})/.exec(str(v));
  return m ? `${m[1]!.padStart(2, '0')}:${m[2]}` : null;
}

export interface HomePlan {
  serviceNotes: Map<string, Record<string, unknown>>;
  events: Map<string, Record<string, unknown>>;
  announcements: Map<string, Record<string, unknown>>;
  departments: Map<string, Record<string, unknown>>;
  roster: Map<string, Record<string, unknown>>;
  assets: Map<string, Record<string, unknown>>;
  skipped: string[];
}

const STATUS: Record<string, string> = { approved: 'published', published: 'published', rejected: 'rejected' };

export function planHome(sheet: Sheet, people: Set<string>): HomePlan {
  const rows = (tab: string) => sheet[tab] ?? [];
  const skipped: string[] = [];

  const serviceNotes = new Map<string, Record<string, unknown>>();
  for (const n of rows('SERVICE_NOTES')) {
    const date = ymd(n.Date);
    const service = str(n.Service) || 'Sabbath Service';
    if (!date) {
      skipped.push(`service note ${str(n.Note_ID)}: no date`);
      continue;
    }
    serviceNotes.set(serviceId(date, slugify(service)), {
      date,
      service,
      sermonTitle: opt(n.Sermon_Title),
      preacher: opt(n.Preacher),
      readings: opt(n.Readings),
      prayerPoints: opt(n.Prayer_Points),
      announcements: opt(n.Announcements),
      notes: opt(n.Notes),
      leadersOnly: yes(n.Leaders_Only),
      sourceId: `SERVICE_NOTES:${str(n.Note_ID)}`,
    });
  }

  const events = new Map<string, Record<string, unknown>>();
  for (const e of rows('SCHEDULING')) {
    const id = str(e.Event_ID);
    const date = ymd(e.Date);
    if (!id || !date || !str(e.Event_Title)) {
      skipped.push(`event ${id}: missing title or date`);
      continue;
    }
    events.set(id, {
      title: str(e.Event_Title),
      date,
      startTime: hhmm(e.Start_Time),
      endDate: ymd(e.End_Date) ?? date,
      endTime: hhmm(e.End_Time),
      location: opt(e.Location),
      description: opt(e.Description),
      service: opt(e.Service_Link),
    });
  }

  const announcements = new Map<string, Record<string, unknown>>();
  for (const a of rows('ANNOUNCEMENTS')) {
    const id = str(a.Ann_ID);
    if (!id || !str(a.Title)) continue;
    announcements.set(id, {
      title: str(a.Title),
      body: opt(a.Body),
      department: opt(a.Department),
      showFrom: ymd(a.Show_From),
      showUntil: ymd(a.Show_Until),
      status: STATUS[str(a.Status).toLowerCase()] ?? 'draft',
      submittedBy: opt(a.Submitted_By),
      eventDate: ymd(a.Event_Date),
      eventTime: hhmm(a.Event_Time),
      venue: opt(a.Venue),
      contact: opt(a.Contact),
    });
  }

  const departments = new Map<string, Record<string, unknown>>();
  for (const d of rows('DB_DEPARTMENTS')) {
    const id = str(d.Dept_ID);
    if (!id || !str(d.Dept_Name)) continue;
    departments.set(id, { name: str(d.Dept_Name), meetingDay: opt(d.Meeting_Day) });
  }

  const roster = new Map<string, Record<string, unknown>>();
  for (const r of rows('ROSTER_VOLUNTEERS')) {
    const id = str(r.Roster_ID);
    const personId = str(r.Member_ID);
    if (!id || !people.has(personId) || !departments.has(str(r.Dept_ID))) {
      skipped.push(`roster ${id}: unknown member or department`);
      continue;
    }
    roster.set(id, {
      personId,
      deptId: str(r.Dept_ID),
      role: opt(r.Role),
      active: !/^(inactive|ended|no|false)$/i.test(str(r.Status)),
      start: ymd(r.Start_Date),
      end: ymd(r.End_Date),
      notes: opt(r.Notes),
    });
  }

  // The Deacons' asset register.
  const num = (v: unknown) => (Number.isFinite(Number(str(v))) && str(v) ? Number(str(v)) : 0);
  const assets = new Map<string, Record<string, unknown>>();
  for (const a of rows('ASSETS')) {
    const id = str(a.Asset_ID);
    if (!id || !str(a.Name)) continue;
    const plan = str(a.Plan_Status).toLowerCase();
    assets.set(id, {
      no: str(a.Asset_No) || id,
      name: str(a.Name),
      category: opt(a.Category),
      location: opt(a.Location),
      qty: Math.max(1, Math.round(num(a.Qty)) || 1),
      condition: opt(a.Condition) ?? 'Good',
      value: num(a.Value),
      acquired: ymd(a.Acquired),
      notes: opt(a.Notes),
      planAction: /replace/i.test(str(a.Plan_Action))
        ? 'Replace'
        : /repair/i.test(str(a.Plan_Action))
          ? 'Repair'
          : null,
      planCost: num(a.Plan_Cost),
      planNeededBy: ymd(a.Plan_Needed_By),
      planNote: opt(a.Plan_Note),
      planStatus: plan === 'planned' ? 'planned' : plan === 'requested' ? 'requested' : plan === 'done' ? 'done' : null,
      requestId: null,
    });
  }

  return { serviceNotes, events, announcements, departments, roster, assets, skipped };
}
