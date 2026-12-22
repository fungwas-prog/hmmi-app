/**
 * A church event or project (a "plan"): its details, its team and who sees it. Its cards
 * (plans/{id}/tasks) are in shared/cards.ts.
 */
import { addDays } from './attendance.js';

/** What someone on a plan's team may do. ('budget' and 'lines' are from the earlier Planner: kept on plans that have them.) */
export type Right = 'lead' | 'details' | 'programme' | 'tasks' | 'budget' | 'lines' | 'team';
export const RIGHTS: Record<'details' | 'programme' | 'tasks' | 'team', string> = {
  details: 'The event itself (name, date, venue)',
  tasks: 'Cards (adds, changes and removes them)',
  programme: 'The programme on the day (ticks, notes, the countdown)',
  team: 'The team and who can see',
};
/** Starting rights for common roles; any role can be given its own. */
export const ROLE_PRESETS: { role: string; rights: Right[]; note: string }[] = [
  { role: 'Project lead', rights: ['lead'], note: 'Everything, including the team' },
  {
    role: 'Project manager',
    rights: ['team', 'details', 'tasks'],
    note: 'Runs the preparations and the team',
  },
  { role: 'Moderator', rights: ['programme'], note: 'Runs the programme on the day' },
  { role: 'Secretary', rights: ['tasks', 'details'], note: 'Keeps the cards and the details' },
  { role: 'Team member', rights: [], note: 'Sees and ticks off only the cards they are on' },
];
export type Part = 'programme' | 'tasks' | 'budget';
export type Visibility = 'everyone' | 'team';
/** An event on a date, or a funded project (building, equipment, mission) that runs until done. */
export type PlanKind = 'event' | 'project';

export interface TeamMember {
  name: string;
  role: string;
  rights: Right[];
}

/** What this person may change on a plan (Elders: everything). */
export function rightsFor(plan: Pick<PlanDoc, 'members'>, personId: string, elder: boolean): Set<Right> {
  const all: Right[] = ['lead', 'details', 'programme', 'tasks', 'budget', 'lines', 'team'];
  if (elder) return new Set(all);
  const mine = plan.members[personId]?.rights ?? [];
  return new Set(mine.includes('lead') ? all : mine);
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
  kind: PlanKind;
  /** The Treasury fund a project's money comes into (e.g. Building Fund). */
  fund: string | null;
  /** Open to the whole church (else the team and Elders only). */
  open: boolean;
  show: Record<Part, Visibility>;
  members: Record<string, TeamMember>;
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  /** The theme or scripture. */
  description: string | null;
  team: string | null;
  status: string;
}

/** Who does something: people on the roll (ids) and names not in the app. */
export interface Who {
  whoIds: string[];
  whoOthers: string[];
}

/** A card as stored (see shared/cards.ts for how it is read). */
export interface PlanTask extends Who {
  id: string;
  title: string;
  due: string | null;
  done: boolean;
  /** The card it sits inside, or none. */
  parentId?: string | null;
  /** Its place among the cards beside it. */
  order?: number;
  /** Marks the branch that was the Order of Service in the earlier Planner: its items are programme items. */
  role?: 'programme' | null;
  /** The card's cost, and what has been paid on it. */
  budget?: number | null;
  spent?: number | null;
  /** A programme item's start time. */
  time?: string | null;
  confirmed?: boolean;
  notes?: string | null;
  /** CAT HH:MM when ticked done. */
  doneTime?: string | null;
  /** From the earlier Planner (the Elders' decision on a price); a changed cost resets it. */
  status?: string | null;
  requestId?: string | null;
  /** Needs transport (a lift, a pick-up or a drop-off). */
  transport?: boolean;
}

export function isActivePlan(
  p: Pick<PlanDoc, 'kind' | 'date' | 'status'> & Partial<Pick<PlanDoc, 'startTime' | 'endTime'>>,
  today: string,
): boolean {
  if (p.kind === 'project') return p.status !== 'done' && p.status !== 'cancelled';
  if (!p.date) return false;
  // One that runs past midnight is still going on the morning after.
  const night = !!p.startTime && !!p.endTime && p.endTime < p.startTime;
  return (night ? addDays(p.date, 1) : p.date) >= today;
}
