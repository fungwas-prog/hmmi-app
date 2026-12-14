/**
 * The Planner: a church event (a crossover night, a conference, a wedding) planned by
 * its team: the programme (order of service), the tasks with who does them and by
 * when, and the budget, whose lines can go to the Treasury as expense requests.
 */
import { addDays } from './attendance.js';

export interface PlanDoc {
  id: string;
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  description: string | null;
  team: string | null;
  status: string;
}

export interface ProgrammeItem {
  id: string;
  order: number;
  time: string | null;
  item: string;
  who: string | null;
  notes: string | null;
}
export interface PlanTask {
  id: string;
  title: string;
  who: string | null;
  due: string | null;
  done: boolean;
}
export interface BudgetLine {
  id: string;
  item: string;
  amount: number;
  requestId: string | null;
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

const prog = (time: string, item: string) => ({ time, item, who: null, notes: null });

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
