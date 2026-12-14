/**
 * The Planner: a church event (a crossover night, a conference, a wedding) planned by
 * its team: the programme (order of service), the tasks with who does them and by
 * when, and the budget, whose lines can go to the Treasury as expense requests.
 */
import { addDays } from './attendance.js';

export type Right = 'lead' | 'details' | 'programme' | 'tasks' | 'budget' | 'team';
export const RIGHTS: Record<Exclude<Right, 'lead'>, string> = {
  details: 'Details (name, date, place)',
  programme: 'Programme',
  tasks: 'Tasks',
  budget: 'Budget',
  team: 'Team and who can see',
};
/** Starting rights for common roles; any role can be given its own. */
export const ROLE_PRESETS: { role: string; rights: Right[]; note: string }[] = [
  { role: 'Project lead', rights: ['lead'], note: 'Everything, including the team' },
  { role: 'Moderator', rights: ['programme'], note: 'Runs the programme for the day' },
  { role: 'Secretary', rights: ['tasks', 'details'], note: 'Keeps the tasks and details' },
  { role: 'Budget officer', rights: ['budget'], note: 'Keeps the budget' },
  { role: 'Electrician', rights: [], note: 'Ticks off their own tasks' },
  { role: 'Team member', rights: [], note: 'Sees the plan; ticks off their own tasks' },
];
export type Part = 'programme' | 'tasks' | 'budget';
export type Visibility = 'everyone' | 'team';

export interface TeamMember {
  name: string;
  role: string;
  rights: Right[];
}

/** What this person may change on a plan (Elders: everything). */
export function rightsFor(plan: Pick<PlanDoc, 'members'>, personId: string, elder: boolean): Set<Right> {
  if (elder) return new Set(['lead', 'details', 'programme', 'tasks', 'budget', 'team']);
  const mine = plan.members[personId]?.rights ?? [];
  return new Set(mine.includes('lead') ? ['lead', 'details', 'programme', 'tasks', 'budget', 'team'] : mine);
}

/** Whether this person sees a part of a plan. */
export function seesPart(
  plan: Pick<PlanDoc, 'members' | 'open' | 'show'>,
  part: Part,
  personId: string,
  elder: boolean,
): boolean {
  return elder || personId in plan.members || (plan.open && plan.show[part] === 'everyone');
}

export interface PlanDoc {
  id: string;
  /** Open to the whole church (else the team and Elders only). */
  open: boolean;
  show: Record<Part, Visibility>;
  members: Record<string, TeamMember>;
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  description: string | null;
  team: string | null;
  status: string;
}

/** Who does something: people on the roll (ids) and names not in the app. */
export interface Who {
  whoIds: string[];
  whoOthers: string[];
}

export interface ProgrammeItem extends Who {
  id: string;
  order: number;
  time: string | null;
  item: string;
  notes: string | null;
}
export interface PlanTask extends Who {
  id: string;
  title: string;
  due: string | null;
  done: boolean;
}
export type LineStatus = 'proposed' | 'approved' | 'rejected' | 'bought';
export const LINE_STATUS: Record<LineStatus, string> = {
  proposed: 'Waiting for approval',
  approved: 'Approved',
  rejected: 'Not approved',
  bought: 'Bought',
};
/** A budget line: what, the estimate, who buys it, the Elders' decision, and what it cost. */
export interface BudgetLine extends Who {
  id: string;
  item: string;
  amount: number;
  status: LineStatus;
  decidedBy: string | null;
  spent: number | null;
  requestId: string | null;
}

/** "Joe Mwale, Ruth Banda, Youth choir". */
export function whoLine(w: Who, nameOf: (id: string) => string | undefined): string {
  return [...w.whoIds.map((id) => nameOf(id) ?? '…'), ...w.whoOthers].join(', ');
}

export interface Reminder {
  personId: string;
  tasks: PlanTask[];
  parts: ProgrammeItem[];
  buying: BudgetLine[];
}

/**
 * What each person on the roll has to do for a plan: tasks not done, their parts in
 * the programme, and approved items to buy.
 */
export function remindersFor(
  tasks: readonly PlanTask[],
  programme: readonly ProgrammeItem[],
  budget: readonly BudgetLine[],
): Reminder[] {
  const out = new Map<string, Reminder>();
  const get = (id: string) => out.get(id) ?? out.set(id, { personId: id, tasks: [], parts: [], buying: [] }).get(id)!;
  for (const t of tasks) if (!t.done) for (const id of t.whoIds) get(id).tasks.push(t);
  for (const p of [...programme].sort((a, b) => a.order - b.order)) for (const id of p.whoIds) get(id).parts.push(p);
  for (const b of budget) if (b.status === 'approved') for (const id of b.whoIds) get(id).buying.push(b);
  return [...out.values()];
}

/** The reminder message for one person. */
export function reminderText(r: Reminder, plan: { title: string; date: string }, first: string): string {
  const day = new Date(`${plan.date}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  const lines = [`Dear ${first}, a reminder for the ${plan.title} on ${day}:`];
  for (const t of r.tasks) lines.push(`• ${t.title}${t.due ? ` (by ${t.due.slice(8)}/${t.due.slice(5, 7)})` : ''}`);
  for (const p of r.parts) lines.push(`• ${p.time ? `${p.time} ` : ''}${p.item}`);
  for (const b of r.buying) lines.push(`• Buy: ${b.item}`);
  lines.push('Thank you and God bless. – HMMI');
  return lines.join('\n');
}

export interface Template {
  name: string;
  title: string;
  startTime: string;
  endTime: string;
  programme: Omit<ProgrammeItem, 'id' | 'order'>[];
  /** Tasks, each due this many days before the event. */
  tasks: { title: string; daysBefore: number }[];
  budget: { item: string }[];
}

const prog = (time: string, item: string) => ({ time, item, whoIds: [], whoOthers: [], notes: null });

export const TEMPLATES: Template[] = [
  {
    name: 'Crossover night',
    title: 'Crossover Night Service',
    startTime: '20:00',
    endTime: '00:30',
    programme: [
      prog('20:00', 'Opening prayer'),
      prog('20:10', 'Praise and worship'),
      prog('21:00', 'Testimonies of the year'),
      prog('21:45', 'Choir and special songs'),
      prog('22:15', 'Word (sermon)'),
      prog('23:15', 'Prayer for the new year'),
      prog('23:55', 'Countdown'),
      prog('00:00', 'Crossover: thanksgiving and blessing'),
      prog('00:15', 'Fellowship and refreshments'),
    ],
    tasks: [
      { title: 'Confirm the preacher and programme', daysBefore: 21 },
      { title: 'Announce it in church and on WhatsApp', daysBefore: 14 },
      { title: 'Sound system, microphones and projector', daysBefore: 7 },
      { title: 'Generator and fuel (in case of power cuts)', daysBefore: 5 },
      { title: 'Ushers and security on duty', daysBefore: 5 },
      { title: 'Decorations and lighting', daysBefore: 3 },
      { title: 'Refreshments for after midnight', daysBefore: 3 },
      { title: 'Transport home for those who need it', daysBefore: 2 },
    ],
    budget: [
      { item: 'Refreshments' },
      { item: 'Fuel for the generator' },
      { item: 'Decorations' },
      { item: 'Transport' },
    ],
  },
  {
    name: 'Blank plan',
    title: '',
    startTime: '',
    endTime: '',
    programme: [],
    tasks: [],
    budget: [],
  },
];

/** A template's tasks, dated back from the event (never before today). */
export function datedTasks(t: Template, date: string, today: string): { title: string; due: string }[] {
  return t.tasks.map((x) => {
    const due = addDays(date, -x.daysBefore);
    return { title: x.title, due: due < today ? today : due };
  });
}

export function overdue(tasks: readonly PlanTask[], today: string): PlanTask[] {
  return tasks.filter((t) => !t.done && t.due && t.due < today);
}

export function budgetTotal(lines: readonly BudgetLine[]): number {
  return Math.round(lines.reduce((s, l) => s + (l.amount || 0), 0) * 100) / 100;
}

/** "in 17 days", "tomorrow", "today", "3 days ago". */
export function countdown(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1) return `in ${days} days`;
  return days === -1 ? 'yesterday' : `${-days} days ago`;
}
