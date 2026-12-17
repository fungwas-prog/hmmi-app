/**
 * The Planner: a church event (a crossover night, a conference, a wedding) planned by
 * its team: the programme (order of service), the tasks with who does them and by
 * when, and the budget, whose lines can go to the Treasury as expense requests.
 */
import { addDays } from './attendance.js';

export type Right = 'lead' | 'details' | 'programme' | 'tasks' | 'budget' | 'lines' | 'team';
export const RIGHTS: Record<Exclude<Right, 'lead'>, string> = {
  details: 'Details (name, date, place)',
  programme: 'Programme',
  tasks: 'Tasks',
  budget: 'Budget',
  lines: 'Their own budget lines (adds and prices them)',
  team: 'Team and who can see',
};
/** Starting rights for common roles; any role can be given its own. */
export const ROLE_PRESETS: { role: string; rights: Right[]; note: string }[] = [
  { role: 'Project lead', rights: ['lead'], note: 'Everything, including the team' },
  {
    role: 'Project manager',
    rights: ['team', 'details', 'tasks'],
    note: 'Runs the preparations and the team; reports progress',
  },
  { role: 'Moderator', rights: ['programme'], note: 'Runs the programme for the day' },
  { role: 'Secretary', rights: ['tasks', 'details'], note: 'Keeps the tasks and details' },
  { role: 'Budget officer', rights: ['budget'], note: 'Keeps the budget' },
  { role: 'Budget contributor', rights: ['lines'], note: 'Adds and prices their own budget lines' },
  { role: 'Electrician', rights: [], note: 'Ticks off their own tasks' },
  { role: 'Team member', rights: [], note: 'Sees the plan; ticks off their own tasks' },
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
  // The whole budget includes one's own lines.
  return new Set(mine.includes('lead') ? all : mine.includes('budget') ? [...mine, 'lines'] : mine);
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
  description: string | null;
  team: string | null;
  status: string;
  /** Server-rolled-up WBS summary kept by syncPlanSummary in the background. */
  summary?: PlanSummary | null;
}

export interface PlanSummary {
  pct: number;
  done: number;
  total: number;
  est: number;
  approved: number;
  spent: number;
  overdueCount: number;
  needQuoteCount: number;
  waitingApprovalCount: number;
  waitingApprovalAmount: number;
  health: NodeHealth;
  /** Items that need transport. */
  transport?: number;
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
  /** Before the day: whoever leads it has confirmed they are ready. */
  ready?: boolean;
  /** On the day: it has happened (ticked off by a moderator), and when. */
  done?: boolean;
  doneAt?: string | null;
}

/** How a programme stands: items, how many are confirmed ready, how many done. */
export function runSheet(items: readonly Pick<ProgrammeItem, 'ready' | 'done'>[]) {
  return {
    total: items.length,
    ready: items.filter((p) => p.ready || p.done).length,
    done: items.filter((p) => p.done).length,
  };
}
export interface PlanTask extends Who {
  id: string;
  title: string;
  due: string | null;
  done: boolean;
  /** The item it sits under (a tree: "Make programme" → "Opening prayer"), or none. */
  parentId?: string | null;
  /** Its place among the items beside it. */
  order?: number;
  /** Marks a subproject branch as the Order of Service (feeds ProgrammeSheet & Run Sheet). */
  role?: 'programme' | null;
  /** What it needs: who (whoIds / whoOthers, the resources), the money and the time. */
  budget?: number | null;
  time?: string | null;
  /** The resources are confirmed (the person agreed, the item is arranged). */
  confirmed?: boolean;
  /** Team-only notes (also used by Moderators on Programme leaves). */
  notes?: string | null;
  /** On the day: CAT HH:MM when ticked done. */
  doneTime?: string | null;
  /** Leaf-level procurement & approval (rolled up automatically to parent subprojects). */
  quote?: string | null;
  status?: LineStatus | null;
  decidedBy?: string | null;
  spent?: number | null;
  requestId?: string | null;
  hired?: boolean;
  /** Needs transport (a lift, a pick-up or a drop-off). */
  transport?: boolean;
}

export interface TaskNode {
  task: PlanTask;
  children: TaskNode[];
  depth: number;
}

/** At most three levels: a task, its items, and theirs. */
export const MAX_TASK_DEPTH = 3;

/** The tasks as a tree: items under their parent, by their place, then date, then name. */
export function taskTree(tasks: readonly PlanTask[]): TaskNode[] {
  const ids = new Set(tasks.map((t) => t.id));
  const kids = new Map<string | null, PlanTask[]>();
  for (const t of tasks) {
    // An item whose parent is gone sits at the top.
    const p = t.parentId && ids.has(t.parentId) && t.parentId !== t.id ? t.parentId : null;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p)!.push(t);
  }
  const by = (a: PlanTask, b: PlanTask) =>
    (a.order ?? 0) - (b.order ?? 0) || (a.due ?? '9').localeCompare(b.due ?? '9') || a.title.localeCompare(b.title);
  const seen = new Set<string>();
  const build = (parent: string | null, depth: number): TaskNode[] =>
    (kids.get(parent) ?? [])
      .filter((t) => !seen.has(t.id) && (seen.add(t.id), true))
      .sort(by)
      .map((task) => ({ task, depth, children: build(task.id, depth + 1) }));
  return build(null, 0);
}

/** How far a branch is: its completed tasks (the items at the ends of the branches) out of all. */
export function progressOf(node: TaskNode): { done: number; total: number; pct: number } {
  if (!node.children.length) {
    const done = node.task.done ? 1 : 0;
    return { done, total: 1, pct: done * 100 };
  }
  let done = 0;
  let total = 0;
  for (const c of node.children) {
    const p = progressOf(c);
    done += p.done;
    total += p.total;
  }
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}

/** The whole plan's progress: completed tasks out of all, as a percentage. */
export function planProgress(tasks: readonly PlanTask[]): { done: number; total: number; pct: number } {
  let done = 0;
  let total = 0;
  for (const n of taskTree(tasks)) {
    const p = progressOf(n);
    done += p.done;
    total += p.total;
  }
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}

/**
 * The money a branch needs (MS Project rule: summary nodes sum their children so
 * manual parent costs can never double-count; rejected leaves count as 0).
 */
export function branchBudget(node: TaskNode): number {
  if (node.children.length) {
    return Math.round(node.children.reduce((t, c) => t + branchBudget(c), 0) * 100) / 100;
  }
  if (node.task.status === 'rejected') return 0;
  return Math.round((node.task.budget ?? 0) * 100) / 100;
}

/** A priced leaf task the Elders can approve: positive budget with a quote source. */
/** The price given is the quote: an item with a price may be approved (a note or photo of the quote is optional). */
export const taskQuoted = (t: Pick<PlanTask, 'budget'>) => (t.budget ?? 0) > 0;

export type NodeHealth = 'on-track' | 'attention' | 'blocked';
export type BlockerKind =
  'overdue' | 'after-event' | 'missing-quote' | 'waiting-approval' | 'unassigned' | 'unconfirmed';

export interface NodeBlocker {
  kind: BlockerKind;
  count: number;
  amount?: number;
  label: string;
  audience: 'elder' | 'lead' | 'budget' | 'team';
  taskIds: string[];
}

export interface NodeRollup {
  isSummary: boolean;
  done: number;
  total: number;
  pct: number;
  complete: boolean;
  est: number;
  approved: number;
  spent: number;
  startDate: string | null;
  endDate: string | null;
  ready: number;
  readyTotal: number;
  overdueCount: number;
  lateAfterEventCount: number;
  unassignedCount: number;
  needQuoteCount: number;
  waitingApprovalCount: number;
  waitingApprovalAmount: number;
  health: NodeHealth;
  blockers: NodeBlocker[];
}

function collectLeaves(node: TaskNode, out: PlanTask[] = []): PlanTask[] {
  if (!node.children.length) {
    out.push(node.task);
    return out;
  }
  for (const c of node.children) collectLeaves(c, out);
  return out;
}

function rollupLeaves(
  leaves: readonly PlanTask[],
  isSummary: boolean,
  ctx: { today: string; eventDate?: string | null },
): NodeRollup {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const total = leaves.length;
  const done = leaves.filter((t) => t.done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const ready = leaves.filter((t) => t.confirmed || t.done).length;

  let est = 0;
  let approved = 0;
  let spent = 0;
  let startDate: string | null = null;
  let endDate: string | null = null;

  const overdueIds: string[] = [];
  const afterEventIds: string[] = [];
  const unassignedIds: string[] = [];
  const needQuoteIds: string[] = [];
  const waitingApprovalIds: string[] = [];
  let waitingApprovalAmount = 0;

  for (const t of leaves) {
    const st: LineStatus = t.status ?? 'proposed';
    const amt = t.budget ?? 0;
    if (amt > 0) {
      if (st !== 'rejected') est += amt;
      if (st === 'approved' || st === 'bought') approved += amt;
      if (st === 'proposed') {
        if (taskQuoted(t)) {
          waitingApprovalIds.push(t.id);
          waitingApprovalAmount += amt;
        } else {
          needQuoteIds.push(t.id);
        }
      }
    }
    if (t.spent && t.spent > 0) spent += t.spent;
    if (t.due) {
      if (!startDate || t.due < startDate) startDate = t.due;
      if (!endDate || t.due > endDate) endDate = t.due;
      if (!t.done && t.due < ctx.today) overdueIds.push(t.id);
      if (!t.done && ctx.eventDate && t.due > ctx.eventDate) afterEventIds.push(t.id);
    }
    if (!t.done && !t.whoIds.length && !t.whoOthers.length) unassignedIds.push(t.id);
  }

  est = r2(est);
  approved = r2(approved);
  spent = r2(spent);
  waitingApprovalAmount = r2(waitingApprovalAmount);

  const blockers: NodeBlocker[] = [];
  if (overdueIds.length) {
    blockers.push({
      kind: 'overdue',
      count: overdueIds.length,
      label: `${overdueIds.length} overdue ${overdueIds.length === 1 ? 'task' : 'tasks'}`,
      audience: 'lead',
      taskIds: overdueIds,
    });
  }
  if (afterEventIds.length) {
    blockers.push({
      kind: 'after-event',
      count: afterEventIds.length,
      label: `${afterEventIds.length} due after the event date`,
      audience: 'lead',
      taskIds: afterEventIds,
    });
  }
  if (waitingApprovalIds.length) {
    blockers.push({
      kind: 'waiting-approval',
      count: waitingApprovalIds.length,
      amount: waitingApprovalAmount,
      label: `${waitingApprovalIds.length} priced ${waitingApprovalIds.length === 1 ? 'item' : 'items'} waiting for Elders`,
      audience: 'elder',
      taskIds: waitingApprovalIds,
    });
  }
  if (needQuoteIds.length) {
    blockers.push({
      kind: 'missing-quote',
      count: needQuoteIds.length,
      label: `${needQuoteIds.length} priced ${needQuoteIds.length === 1 ? 'item needs' : 'items need'} a quote`,
      audience: 'budget',
      taskIds: needQuoteIds,
    });
  }
  if (unassignedIds.length) {
    blockers.push({
      kind: 'unassigned',
      count: unassignedIds.length,
      label: `${unassignedIds.length} unassigned`,
      audience: 'lead',
      taskIds: unassignedIds,
    });
  }

  const health: NodeHealth =
    overdueIds.length || afterEventIds.length
      ? 'blocked'
      : needQuoteIds.length || waitingApprovalIds.length || unassignedIds.length
        ? 'attention'
        : 'on-track';

  return {
    isSummary,
    done,
    total,
    pct,
    complete: total > 0 && done === total,
    est,
    approved,
    spent,
    startDate,
    endDate,
    ready,
    readyTotal: total,
    overdueCount: overdueIds.length,
    lateAfterEventCount: afterEventIds.length,
    unassignedCount: unassignedIds.length,
    needQuoteCount: needQuoteIds.length,
    waitingApprovalCount: waitingApprovalIds.length,
    waitingApprovalAmount,
    health,
    blockers,
  };
}

/** Background rollup for a single WBS node (Subproject or Leaf). */
export function rollupNode(node: TaskNode, ctx: { today: string; eventDate?: string | null }): NodeRollup {
  return rollupLeaves(collectLeaves(node), node.children.length > 0, ctx);
}

/** Background rollup for the whole Cover Project from its task tree. */
export function rollupPlan(tasks: readonly PlanTask[], ctx: { today: string; eventDate?: string | null }): NodeRollup {
  const leaves: PlanTask[] = [];
  for (const n of taskTree(tasks)) collectLeaves(n, leaves);
  return rollupLeaves(leaves, true, ctx);
}

/** Compact serializable summary stored on plans/{planId} by syncPlanSummary. */
export function planSummaryFrom(
  tasks: readonly PlanTask[],
  ctx: { today: string; eventDate?: string | null },
): PlanSummary {
  const r = rollupPlan(tasks, ctx);
  return {
    pct: r.pct,
    done: r.done,
    total: r.total,
    est: r.est,
    approved: r.approved,
    spent: r.spent,
    overdueCount: r.overdueCount,
    needQuoteCount: r.needQuoteCount,
    waitingApprovalCount: r.waitingApprovalCount,
    waitingApprovalAmount: r.waitingApprovalAmount,
    health: r.health,
    transport: tasks.filter((t) => t.transport && !tasks.some((c) => c.parentId === t.id)).length,
  };
}

/** Whether a stored summary still matches the tasks (the app then asks the server to refresh it). */
export function sameSummary(a: PlanSummary | null | undefined, b: PlanSummary): boolean {
  if (!a) return b.total === 0;
  return (Object.keys(b) as (keyof PlanSummary)[]).every((k) => a[k] === b[k]);
}

/** Ordered leaf items under the Programme subproject branch (role === 'programme'). */
export function programmeItemsFromTree(tasks: readonly PlanTask[]): PlanTask[] {
  const out: PlanTask[] = [];
  const walk = (nodes: readonly TaskNode[], inProg: boolean) => {
    for (const n of nodes) {
      const next = inProg || n.task.role === 'programme';
      if (n.children.length) walk(n.children, next);
      else if (next) out.push(n.task);
    }
  };
  walk(taskTree(tasks), false);
  return out;
}

/** A line of the programme: an item under the Programme task, and for a rota (an item with
 * names under it, like Translators or Ushers) the names in it. */
export interface ProgrammeLine {
  task: PlanTask;
  names: string[];
}

/**
 * The programme from the task tree: the first top-level task marked as the Order of Service,
 * and the items directly under it in order (a rota's names gathered onto its one line).
 */
export function programmeFromTree(tasks: readonly PlanTask[]): { branch: PlanTask | null; lines: ProgrammeLine[] } {
  const root = taskTree(tasks).find((n) => n.task.role === 'programme');
  if (!root) return { branch: null, lines: [] };
  const names = (n: TaskNode): string[] => (n.children.length ? n.children.flatMap(names) : [n.task.title]);
  return {
    branch: root.task,
    lines: root.children.map((c) => ({ task: c.task, names: c.children.length ? c.children.flatMap(names) : [] })),
  };
}

/** Priced items (or bought / hired ones) gathered under the top-level task they belong to: the Budget tab. */
export function pricedByBranch(
  tasks: readonly PlanTask[],
): { top: PlanTask; items: PlanTask[]; est: number; approved: number; spent: number }[] {
  const out: { top: PlanTask; items: PlanTask[]; est: number; approved: number; spent: number }[] = [];
  const priced = (t: PlanTask) => (t.budget ?? 0) > 0 || t.status === 'bought';
  for (const root of taskTree(tasks)) {
    const items = collectLeaves(root).filter(priced);
    if (!items.length) continue;
    const r = rollupLeaves(items, true, { today: '0000-00-00' });
    out.push({ top: root.task, items, est: r.est, approved: r.approved, spent: r.spent });
  }
  return out;
}

/** Tasks assigned to a person: their own tasks plus everything under a subproject they lead/own. */
export function assignedTasksFor(tasks: readonly PlanTask[], personId: string): PlanTask[] {
  const out: PlanTask[] = [];
  const walk = (nodes: readonly TaskNode[], inherited: boolean) => {
    for (const n of nodes) {
      const mine = inherited || n.task.whoIds.includes(personId);
      if (mine) out.push(n.task);
      if (n.children.length) walk(n.children, mine);
    }
  };
  walk(taskTree(tasks), false);
  return out;
}

/** Priced or bought leaf tasks in tree order (feeds the unified Budget & Treasury lens). */
export function pricedLeavesFromTree(tasks: readonly PlanTask[]): PlanTask[] {
  const out: PlanTask[] = [];
  const walk = (nodes: readonly TaskNode[]) => {
    for (const n of nodes) {
      if (n.children.length) walk(n.children);
      else if ((n.task.budget ?? 0) > 0 || n.task.status === 'bought') out.push(n.task);
    }
  };
  walk(taskTree(tasks));
  return out;
}

export interface Pacing {
  status: 'on-time' | 'behind' | 'ahead';
  minutes: number;
  label: string;
  nextItemId: string | null;
}

function parseClock(hhmm: string | null | undefined): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const h = Number(hhmm.slice(0, 2));
  const m = Number(hhmm.slice(3, 5));
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Live Run-Sheet pacing: compares the latest ticked item's actual done time against its
 * scheduled time (handles midnight rollover cleanly for overnight programmes).
 */
export function runSheetPacing(
  items: readonly {
    id: string;
    time?: string | null;
    done?: boolean;
    doneTime?: string | null;
    doneAt?: string | null;
  }[],
): Pacing | null {
  if (!items.length) return null;
  const nextItemId = items.find((x) => !x.done)?.id ?? null;
  let last: { sched: number; actual: number } | null = null;
  for (const x of items) {
    if (!x.done) continue;
    const sched = parseClock(x.time);
    const actual = parseClock(x.doneTime ?? x.doneAt);
    if (sched !== null && actual !== null) last = { sched, actual };
  }
  if (!last) return nextItemId ? { status: 'on-time', minutes: 0, label: '', nextItemId } : null;
  let diff = last.actual - last.sched;
  if (diff < -720) diff += 1440;
  if (diff > 720) diff -= 1440;
  const status: Pacing['status'] = Math.abs(diff) <= 4 ? 'on-time' : diff > 4 ? 'behind' : 'ahead';
  const label =
    status === 'on-time' ? 'On time' : status === 'behind' ? `Running ${diff} min behind` : `${-diff} min ahead`;
  return { status, minutes: diff, label, nextItemId };
}

/** An item and everything under it (to remove a branch). */
export function branchIds(tasks: readonly PlanTask[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++)
    for (const t of tasks) if (t.parentId === out[i] && !out.includes(t.id)) out.push(t.id);
  return out;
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
  /** Where the price comes from (a shop's quotation, who checked it): needed before the Elders approve. */
  quote?: string | null;
}

/** A line the Elders can approve: priced, with a quote for that price. */
/** The price given is the quote (a note or photo of it is optional). */
export const quoted = (l: Pick<BudgetLine, 'amount'>) => l.amount > 0;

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

/** An item in the tree approved to be bought or hired, as a line to buy (for reminders). */
function toBuy(t: PlanTask): BudgetLine | null {
  if (t.status !== 'approved' || !((t.budget ?? 0) > 0)) return null;
  return {
    id: t.id,
    item: t.title,
    amount: t.budget ?? 0,
    whoIds: t.whoIds,
    whoOthers: t.whoOthers,
    status: 'approved',
    decidedBy: t.decidedBy ?? null,
    spent: null,
    requestId: t.requestId ?? null,
    quote: t.quote ?? null,
  };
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
  for (const t of tasks)
    if (!t.done) {
      const line = toBuy(t);
      for (const id of t.whoIds) {
        if (line) get(id).buying.push(line);
        else get(id).tasks.push(t);
      }
    }
  for (const p of [...programme].sort((a, b) => a.order - b.order)) for (const id of p.whoIds) get(id).parts.push(p);
  for (const b of budget) if (b.status === 'approved') for (const id of b.whoIds) get(id).buying.push(b);
  return [...out.values()];
}

/**
 * What people not on the app (a guest preacher, "Youth choir") have to do, so the lead can
 * copy their reminder into WhatsApp.
 */
export function guestReminders(
  tasks: readonly PlanTask[],
  programme: readonly ProgrammeItem[],
  budget: readonly BudgetLine[],
): (Pick<Reminder, 'tasks' | 'parts' | 'buying'> & { name: string })[] {
  const out = new Map<string, Pick<Reminder, 'tasks' | 'parts' | 'buying'> & { name: string }>();
  const of = (raw: string) => {
    const name = raw.trim();
    const key = name.toLowerCase();
    return out.get(key) ?? out.set(key, { name, tasks: [], parts: [], buying: [] }).get(key)!;
  };
  for (const t of tasks)
    if (!t.done) {
      const line = toBuy(t);
      for (const n of t.whoOthers) {
        if (!n.trim()) continue;
        if (line) of(n).buying.push(line);
        else of(n).tasks.push(t);
      }
    }
  for (const p of [...programme].sort((a, b) => a.order - b.order))
    for (const n of p.whoOthers) if (n.trim()) of(n).parts.push(p);
  for (const b of budget) if (b.status === 'approved') for (const n of b.whoOthers) if (n.trim()) of(n).buying.push(b);
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** A budget line for something hired (a genset, chairs, a tent) rather than bought. */
export const isHire = (item: string) => /\bhir(e|ed|ing)\b/i.test(item);
/** How a line reads: buying, or hiring. */
export function lineWords(item: string) {
  return isHire(item)
    ? { doing: 'Hiring', nobody: 'Nobody given to hire it yet', done: 'Hired', who: 'Who hires it', verb: 'Hire' }
    : { doing: 'Buying', nobody: 'Nobody given to buy it yet', done: 'Bought', who: 'Who buys it', verb: 'Buy' };
}

/** The reminder message for one person (on the app or not). */
export function reminderText(
  r: Pick<Reminder, 'tasks' | 'parts' | 'buying'>,
  plan: { title: string; date: string },
  first: string,
): string {
  const day = plan.date
    ? new Date(`${plan.date}T12:00:00Z`).toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      })
    : '';
  const lines = [`Dear ${first}, a reminder for the ${plan.title}${day ? ` on ${day}` : ''}:`];
  for (const t of r.tasks) lines.push(`• ${t.title}${t.due ? ` (by ${t.due.slice(8)}/${t.due.slice(5, 7)})` : ''}`);
  for (const p of r.parts) lines.push(`• ${p.time ? `${p.time} ` : ''}${p.item}`);
  for (const b of r.buying) lines.push(`• ${lineWords(b.item).verb}: ${b.item}`);
  lines.push('Thank you and God bless. – HMMI');
  return lines.join('\n');
}

export interface Template {
  name: string;
  kind?: PlanKind;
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
    name: 'Overnight prayer',
    kind: 'event',
    title: 'Overnight Prayer Programme',
    startTime: '19:00',
    endTime: '05:00',
    programme: [
      prog('19:00', 'Start: opening prayer and welcome'),
      prog('', 'Intercession'),
      prog('', 'Singing'),
      prog('', 'Spiritual motivation'),
      prog('', 'Drama and poetry'),
      prog('', 'Singing'),
      prog('', 'Testimonies'),
      prog('05:00', 'Closing prayer and blessing'),
    ],
    tasks: [
      { title: 'Confirm everyone on the programme (and who stands in)', daysBefore: 7 },
      { title: 'Adverts: radio station, Facebook, flyers, banner', daysBefore: 10 },
      { title: 'Check prices of the electricals and generator', daysBefore: 7 },
      { title: 'Ushers on duty', daysBefore: 5 },
      { title: 'Security on duty', daysBefore: 5 },
      { title: 'Translators', daysBefore: 5 },
      { title: 'Children: who looks after them', daysBefore: 5 },
      { title: 'Water, toilets (bulbs, rope, bucket)', daysBefore: 2 },
      { title: 'Set up the speakers and sound check', daysBefore: 0 },
    ],
    budget: [
      { item: 'Generator ×1 (and fuel)' },
      { item: 'Mixer ×1' },
      { item: 'Microphones ×3' },
      { item: 'Speakers ×2' },
      { item: 'Bulbs ×10, bulb holders, switches ×2, socket outlet' },
      { item: 'Fans ×2' },
      { item: 'Cables and power pack' },
      { item: 'Candles' },
      { item: 'Toilet: 2 bulbs, 2 bulb holders' },
      { item: 'Water' },
    ],
  },
  {
    name: 'Special Sabbath / Guest Speaker',
    kind: 'event',
    title: 'Special Sabbath Service',
    startTime: '09:00',
    endTime: '13:00',
    programme: [
      prog('09:00', 'Sabbath school and opening prayer'),
      prog('10:00', 'Praise and worship'),
      prog('10:30', 'Welcome and announcements'),
      prog('10:45', 'Choir and special song'),
      prog('11:00', 'Guest speaker (Word)'),
      prog('12:15', 'Prayer and benediction'),
      prog('12:30', 'Fellowship lunch'),
    ],
    tasks: [
      { title: 'Confirm guest speaker, topic and travel', daysBefore: 21 },
      { title: 'Announce in church and on WhatsApp', daysBefore: 14 },
      { title: 'Arrange hospitality and lunch', daysBefore: 7 },
      { title: 'Prepare sound, projector and choir', daysBefore: 3 },
      { title: 'Assign ushers and protocol for guest', daysBefore: 2 },
    ],
    budget: [
      { item: 'Guest transport / fuel' },
      { item: 'Fellowship lunch and water' },
      { item: 'Speaker honorarium' },
    ],
  },
  {
    name: 'Conference / Camp Meeting',
    kind: 'event',
    title: 'Church Conference',
    startTime: '08:30',
    endTime: '17:00',
    programme: [
      prog('08:30', 'Arrival and registration'),
      prog('09:00', 'Morning devotion and praise'),
      prog('09:45', 'Session 1'),
      prog('11:15', 'Tea break'),
      prog('11:45', 'Session 2'),
      prog('13:00', 'Lunch fellowship'),
      prog('14:30', 'Workshops / Q&A'),
      prog('16:00', 'Closing prayer and commissioning'),
    ],
    tasks: [
      { title: 'Confirm venue, speakers and theme', daysBefore: 30 },
      { title: 'Open registration and announce dates', daysBefore: 21 },
      { title: 'Catering plan and drinking water', daysBefore: 10 },
      { title: 'Sound, generator, tents and chairs', daysBefore: 7 },
      { title: 'First aid, security and parking', daysBefore: 5 },
      { title: 'Print programmes and name tags', daysBefore: 3 },
    ],
    budget: [
      { item: 'Venue / tents and chairs' },
      { item: 'Catering and water' },
      { item: 'Sound and generator fuel' },
      { item: 'Printed materials' },
      { item: 'Speaker hospitality' },
    ],
  },
  {
    name: 'Wedding / Dedication',
    kind: 'event',
    title: 'Wedding Service',
    startTime: '10:00',
    endTime: '12:30',
    programme: [
      prog('10:00', 'Guests seated and prelude'),
      prog('10:15', 'Processional'),
      prog('10:30', 'Opening prayer and welcome'),
      prog('10:45', 'Worship song'),
      prog('11:00', 'Word and charge'),
      prog('11:30', 'Vows, rings and blessing'),
      prog('12:00', 'Signing and presentation'),
      prog('12:15', 'Recessional and photos'),
    ],
    tasks: [
      { title: 'Confirm officiating minister and counselling', daysBefore: 30 },
      { title: 'Rehearsal with wedding party', daysBefore: 3 },
      { title: 'Church cleaning and floral decor', daysBefore: 2 },
      { title: 'Sound, microphones and choir', daysBefore: 2 },
      { title: 'Ushers and seating plan', daysBefore: 2 },
    ],
    budget: [
      { item: 'Church cleaning and decor' },
      { item: 'Sound / generator fuel' },
      { item: 'Water for ushers and choir' },
    ],
  },
  {
    name: 'Memorial Service',
    kind: 'event',
    title: 'Memorial Service',
    startTime: '10:00',
    endTime: '12:00',
    programme: [
      prog('10:00', 'Opening hymn and prayer'),
      prog('10:15', 'Scripture reading'),
      prog('10:30', 'Life tribute and family remarks'),
      prog('11:00', 'Choir song of comfort'),
      prog('11:15', 'Word of hope'),
      prog('11:45', 'Closing prayer and benediction'),
    ],
    tasks: [
      { title: 'Liaise with the bereaved family on tributes', daysBefore: 4 },
      { title: 'Confirm preacher and choir', daysBefore: 3 },
      { title: 'Prepare sound, projector and seating', daysBefore: 1 },
      { title: 'Coordinate care team and refreshments', daysBefore: 1 },
    ],
    budget: [
      { item: 'Drinking water and refreshments' },
      { item: 'Printed order of service' },
      { item: 'Transport support' },
    ],
  },
  {
    name: 'Funded project',
    kind: 'project',
    title: '',
    startTime: '',
    endTime: '',
    programme: [],
    tasks: [
      { title: 'Define scope and gather supplier quotations', daysBefore: 21 },
      { title: 'Submit project budget for Elders’ approval', daysBefore: 14 },
      { title: 'Inspect work and collect all receipts', daysBefore: 3 },
      { title: 'Share completion report with church leadership', daysBefore: 0 },
    ],
    budget: [{ item: 'Materials / equipment' }, { item: 'Labour / contractor' }, { item: 'Transport and delivery' }],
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

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The budget asked for: every line except those the Elders turned down. */
export function budgetTotal(lines: readonly BudgetLine[]): number {
  return round2(lines.filter((l) => l.status !== 'rejected').reduce((s, l) => s + (l.amount || 0), 0));
}

/** The budget the Elders approved (bought lines included). */
export function approvedBudget(lines: readonly BudgetLine[]): number {
  return round2(
    lines.filter((l) => l.status === 'approved' || l.status === 'bought').reduce((s, l) => s + (l.amount || 0), 0),
  );
}

/** Still being planned: an event until its day, a project until it is done or cancelled. */
export function isActivePlan(p: Pick<PlanDoc, 'kind' | 'date' | 'status'>, today: string): boolean {
  return p.kind === 'project' ? p.status !== 'done' && p.status !== 'cancelled' : p.date >= today;
}

/** A plan's programme order, renumbered 10, 20, 30… (two items can share a number after copying). */
export function renumber<T extends { id: string; order: number }>(items: readonly T[]): Map<string, number> {
  return new Map(
    [...items].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map((x, i) => [x.id, (i + 1) * 10]),
  );
}

/** "in 17 days", "tomorrow", "today", "3 days ago". */
export function countdown(date: string, today: string): string {
  // A project may not have a target date yet (it waits on its resources).
  if (!date) return 'no target date yet';
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1) return `in ${days} days`;
  return days === -1 ? 'yesterday' : `${-days} days ago`;
}

/** An icon for a card, from the words in its title (a folder when nothing fits). */
export function tileIcon(title: string): import('./icons.js').IconName {
  const t = title.toLowerCase();
  const has = (...w: string[]) => w.some((x) => t.includes(x));
  if (has('program', 'service', 'order of')) return 'programme';
  if (has('advert', 'publicity', 'flyer', 'banner', 'announce')) return 'publish';
  if (has('sound', 'mic', 'music', 'equipment')) return 'mic';
  if (has('light', 'electric', 'bulb')) return 'tip';
  if (has('hire', 'genset', 'generator', 'transport')) return 'bus';
  if (has('usher')) return 'team';
  if (has('security')) return 'shield';
  if (has('translat')) return 'language';
  if (has('deacon', 'food', 'refresh', 'water', 'candle', 'catering')) return 'food';
  if (has('buy', 'material', 'purchase', 'budget')) return 'cash';
  if (has('children', 'care', 'visit')) return 'heart';
  return 'folder';
}

/** What a card's items add up to: done, the price of what is not turned down, and what needs transport. */
export function itemsSummary(items: readonly PlanTask[]): {
  done: number;
  total: number;
  pct: number;
  budget: number;
  transport: PlanTask[];
} {
  const done = items.filter((t) => t.done).length;
  const budget = items.reduce((a, t) => a + (t.status === 'rejected' ? 0 : (t.budget ?? 0)), 0);
  return {
    done,
    total: items.length,
    pct: items.length ? Math.round((done / items.length) * 100) : 0,
    budget: Math.round(budget * 100) / 100,
    transport: items.filter((t) => t.transport),
  };
}
