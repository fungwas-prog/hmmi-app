/**
 * Version 55 (the church Sheet) to 2.0: a pure plan, built from the Sheet's
 * rows, that the migrate-sheet script writes to Firestore and then checks.
 * Ids are kept (Member_ID, Family_ID), so running it twice changes nothing.
 */
import {
  attendanceId,
  AWAY_REASONS,
  serviceId,
  slugify,
  type AwayReason,
  type Meeting,
} from '../../shared/attendance.js';
import type { Role } from '../../shared/roles.js';

export type Row = Record<string, unknown>;
export type Sheet = Record<string, Row[]>;

export interface PersonPlan {
  roll: {
    name: string;
    kind: 'member' | 'visitor';
    status: 'active' | 'inactive' | 'transferred' | 'deceased';
    familyId: string | null;
    familyRole: string | null;
    phone: string | null;
    gender: 'Male' | 'Female' | null;
  };
  profile: Record<string, string | null>;
}

export interface AttendancePlan {
  serviceId: string;
  serviceDate: string;
  meeting: string;
  personId: string;
  state: 'present' | 'away';
  reason: AwayReason | null;
  note: string | null;
  tapAt: Date;
  sourceId: string;
}

export interface Plan {
  people: Map<string, PersonPlan>;
  families: Map<string, { name: string }>;
  attendance: Map<string, AttendancePlan>;
  meetings: Meeting[];
  funds: { name: string; type: string; description: string | null; active: boolean }[];
  access: Map<string, { personId: string; familyId: string | null; roles: Role[] }>;
  report: {
    source: Record<string, number>;
    duplicatesCollapsed: number;
    skipped: string[];
  };
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const opt = (v: unknown) => str(v) || null;

/** A date cell (Date, "yyyy-mm-dd" or "dd/mm/yyyy") as yyyy-mm-dd, in the Sheet's local calendar. */
export function ymd(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getUTCFullYear()}-${p(v.getUTCMonth() + 1)}-${p(v.getUTCDate())}`;
  }
  const s = str(v);
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : null;
}

export function gender(v: unknown): 'Male' | 'Female' | null {
  const s = str(v).toLowerCase();
  if (s === 'm' || s === 'male') return 'Male';
  if (s === 'f' || s === 'female') return 'Female';
  return null;
}

export function familyRole(v: unknown): string | null {
  const s = str(v).toLowerCase();
  return ['head', 'spouse', 'child', 'dependant', 'relative', 'other'].includes(s) ? s : null;
}

export function status(v: unknown): { kind: 'member' | 'visitor'; status: PersonPlan['roll']['status'] } {
  const s = str(v).toLowerCase();
  if (s === 'visitor') return { kind: 'visitor', status: 'active' };
  if (s === 'inactive' || s === 'transferred' || s === 'deceased') return { kind: 'member', status: s };
  return { kind: 'member', status: 'active' };
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** "Wednesday" -> [3]; "First Saturday" -> [6] with label 1st; blank -> any day. */
export function meeting(name: string, day: unknown): Meeting {
  const d = str(day).toLowerCase();
  const i = DAYS.findIndex((x) => d.includes(x));
  const m: Meeting = { name, slug: slugify(name), days: i >= 0 ? [i] : [] };
  if (/^first/.test(d)) m.label = '1st';
  if (/^last/.test(d)) m.label = 'last';
  return m;
}

/** Version 55 notes on away marks read "Reported at <service> — <note>". */
function splitAwayNote(notes: string): { service: string | null; note: string | null } {
  const m = notes.match(/^Reported at (.+?)(?: — (.*))?$/);
  if (!m) return { service: null, note: notes || null };
  return { service: m[1]!.trim(), note: m[2]?.trim() || null };
}

/** A roster row counts when it has started and not ended (blank = open-ended), as in Version 55. */
function current(row: Row, today: string): boolean {
  const start = ymd(row.Start_Date);
  const end = ymd(row.End_Date);
  if (str(row.Status) && str(row.Status).toLowerCase() !== 'active') return false;
  return (!start || start <= today) && (!end || end >= today);
}

export function planMigration(sheet: Sheet, today: string): Plan {
  const rows = (tab: string) => sheet[tab] ?? [];
  const report: Plan['report'] = { source: {}, duplicatesCollapsed: 0, skipped: [] };
  for (const [tab, r] of Object.entries(sheet)) report.source[tab] = r.length;

  // Families
  const families = new Map<string, { name: string }>();
  const familyAddress = new Map<string, string>();
  for (const f of rows('REF_FAMILIES')) {
    const id = str(f.Family_ID);
    if (!id) continue;
    families.set(id, { name: str(f.Family_Name) || id });
    if (str(f.Home_Address)) familyAddress.set(id, str(f.Home_Address));
  }

  // People
  const people = new Map<string, PersonPlan>();
  for (const m of rows('DB_MEMBERS')) {
    const id = str(m.Member_ID);
    if (!id) continue;
    const name = [str(m['First Name']), str(m['Last Name'])].filter(Boolean).join(' ');
    if (!name) {
      report.skipped.push(`${id}: no name`);
      continue;
    }
    const fam = str(m.Family_ID) && families.has(str(m.Family_ID)) ? str(m.Family_ID) : null;
    const st = status(m.Status);
    people.set(id, {
      roll: {
        name,
        kind: st.kind,
        status: st.status,
        familyId: fam,
        familyRole: fam ? familyRole(m.Family_Role) : null,
        phone: opt(m.Phone),
        gender: gender(m.Gender),
      },
      profile: {
        email: opt(m.Email)?.toLowerCase() ?? null,
        // A family's home address fills in a member's own address when it is empty.
        address: opt(m.Address) ?? (fam ? (familyAddress.get(fam) ?? null) : null),
        birthDate: ymd(m.DOB),
        joined: ymd(m.Date_Joined),
        middleName: opt(m['Middle Name']),
        occupation: opt(m['Skills/Profession']),
      },
    });
  }

  // Meetings
  const meetings = rows('REF_SERVICES')
    .filter((s) => str(s.Service_Name))
    .map((s) => meeting(str(s.Service_Name), s.Meeting_Day));
  const known = new Set(meetings.map((m) => m.name));
  const ensureMeeting = (name: string) => {
    if (!known.has(name)) {
      meetings.push(meeting(name, ''));
      known.add(name);
    }
  };

  // Attendance (present)
  const attendance = new Map<string, AttendancePlan>();
  for (const a of rows('LOG_ATTENDANCE')) {
    const personId = str(a.Member_ID);
    const date = ymd(a.Date);
    const svcName = str(a.Service);
    if (!personId || !date || !svcName) {
      report.skipped.push(`attendance ${str(a.Log_ID)}: missing member, date or service`);
      continue;
    }
    if (!people.has(personId)) {
      report.skipped.push(`attendance ${str(a.Log_ID)}: unknown member`);
      continue;
    }
    ensureMeeting(svcName);
    const svc = serviceId(date, slugify(svcName));
    const id = attendanceId(svc, personId);
    if (attendance.has(id)) {
      report.duplicatesCollapsed++;
      continue;
    }
    const ts = a.Timestamp instanceof Date ? a.Timestamp : new Date(`${date}T07:00:00Z`);
    attendance.set(id, {
      serviceId: svc,
      serviceDate: date,
      meeting: svcName,
      personId,
      state: 'present',
      reason: null,
      note: null,
      tapAt: ts,
      sourceId: `LOG_ATTENDANCE:${str(a.Log_ID)}`,
    });
  }

  // Away marks (LOG_PASTORAL rows whose type is an away reason). Present wins over away.
  for (const p of rows('LOG_PASTORAL')) {
    const reason = str(p.Interaction_Type) as AwayReason;
    if (!AWAY_REASONS.includes(reason)) continue;
    const personId = str(p.Member_ID);
    const date = ymd(p.Date);
    if (!people.has(personId) || !date) {
      report.skipped.push(`away ${str(p.Log_ID)}: unknown member or date`);
      continue;
    }
    const { service, note } = splitAwayNote(str(p.Notes));
    const svcName = service ?? 'Sabbath Service';
    ensureMeeting(svcName);
    const svc = serviceId(date, slugify(svcName));
    const id = attendanceId(svc, personId);
    if (attendance.has(id)) continue;
    attendance.set(id, {
      serviceId: svc,
      serviceDate: date,
      meeting: svcName,
      personId,
      state: 'away',
      reason,
      note: note ? note.slice(0, 200) : null,
      tapAt: new Date(`${date}T07:00:00Z`),
      sourceId: `LOG_PASTORAL:${str(p.Log_ID)}`,
    });
  }

  // Finance funds
  const funds = rows('FIN_CATEGORIES')
    .filter((c) => str(c.Category))
    .map((c) => ({
      name: str(c.Category),
      type: str(c.Type) || 'Income',
      description: opt(c.Description),
      active: !/^(no|false|0)$/i.test(str(c.Active)),
    }));

  // Roles from the roster (Version 55's department rules), for people with an email.
  const depts = new Map(rows('DB_DEPARTMENTS').map((d) => [str(d.Dept_ID), str(d.Dept_Name).toLowerCase()]));
  const roles = new Map<string, Set<Role>>();
  for (const r of rows('ROSTER_VOLUNTEERS')) {
    const id = str(r.Member_ID);
    if (!people.has(id) || !current(r, today)) continue;
    const dn = depts.get(str(r.Dept_ID)) ?? '';
    const role = str(r.Role).toLowerCase();
    const set = roles.get(id) ?? new Set<Role>(['member']);
    if (/usher/.test(dn)) set.add('usher');
    if (/deacon/.test(dn)) set.add('deacon');
    if (/visitation/.test(dn)) set.add('care');
    if (/finance/.test(dn) || /treasurer/.test(role)) set.add('treasurer');
    if (/elder/.test(dn)) set.add('elder');
    roles.set(id, set);
  }
  const access = new Map<string, { personId: string; familyId: string | null; roles: Role[] }>();
  for (const [id, p] of people) {
    const email = p.profile.email;
    if (!email) continue;
    access.set(email, {
      personId: id,
      familyId: p.roll.familyId,
      roles: [...(roles.get(id) ?? new Set<Role>(['member']))],
    });
  }

  return { people, families, attendance, meetings, funds, access, report };
}

/** Totals to compare between the Sheet and Firestore (the Phase 3 gate). */
export function totals(plan: Pick<Plan, 'people' | 'families' | 'attendance'>) {
  const perService: Record<string, number> = {};
  for (const a of plan.attendance.values()) {
    const k = `${a.serviceId}:${a.state}`;
    perService[k] = (perService[k] ?? 0) + 1;
  }
  return {
    people: plan.people.size,
    activeMembers: [...plan.people.values()].filter((p) => p.roll.kind === 'member' && p.roll.status === 'active')
      .length,
    visitors: [...plan.people.values()].filter((p) => p.roll.kind === 'visitor').length,
    families: plan.families.size,
    attendance: plan.attendance.size,
    perService,
  };
}
