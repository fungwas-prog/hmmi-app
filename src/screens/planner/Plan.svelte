<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  /** One plan: details, programme (order of service), tasks, budget, and reminders to those taking part. */
  import { onDestroy, untrack } from 'svelte';
  import {
    collection,
    doc,
    getDoc,
    onSnapshot,
    type QueryDocumentSnapshot,
    type Unsubscribe,
  } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import PeoplePicker from '../../lib/PeoplePicker.svelte';
  import ProgrammeSheet from '../../lib/ProgrammeSheet.svelte';
  import TeamSheet from './TeamSheet.svelte';
  import NodeCard from './NodeCard.svelte';
  import Attachments from '../../lib/Attachments.svelte';
  import { addDays, churchDate, churchTime } from '../../../shared/attendance';
  import { kwacha, parseAmount } from '../../../shared/finance';
  import { requestNumber, STATUS_LABEL, type RequestStatus } from '../../../shared/expenses';
  import { whatsApp } from '../../../shared/messages';
  import {
    LINE_STATUS,
    budgetTotal,
    countdown,
    overdue,
    reminderText,
    remindersFor,
    whoLine,
    rightsFor,
    seesPart,
    type BudgetLine,
    type LineStatus,
    type PlanDoc,
    renumber,
    runSheet,
    taskTree,
    assignedTasksFor,
    planProgress,
    programmeFromTree,
    pricedByBranch,
    rollupPlan,
    planSummaryFrom,
    type PlanSummary,
    sameSummary,
    runSheetPacing,
    progressOf,
    branchBudget,
    branchIds,
    MAX_TASK_DEPTH,
    type TaskNode,
    quoted,
    lineWords,
    guestReminders,
    type PlanTask,
    type ProgrammeItem,
  } from '../../../shared/planner';
  import { isElder, isTreasurer, type Role } from '../../../shared/roles';
  import { checkRequest, totalsFrom, type Allocation, type Totals } from '../../../shared/projects';
  import { refreshPlanSummary, refreshProject } from '../../lib/projects';
  import { syncPlanActivity } from '../../lib/planActivity';
  import { planActivityId } from '../../../shared/activities';
  import { callName } from '../../../shared/duplicates';
  import { DEFAULT_FUNDS } from '../../../shared/finance';
  import { notifyOthers } from '../../lib/push';

  let {
    plan,
    uid,
    roles,
    name,
    onback,
    personId,
  }: { plan: PlanDoc; uid: string; roles: Role[]; name: string; onback: () => void; personId: string } = $props();

  const today = churchDate(Date.now());
  const elder = $derived(isElder(roles));
  // What this person may change, and which parts they see (the rules enforce the same).
  const my = $derived(rightsFor(plan, personId, elder));
  const canDetails = $derived(my.has('details'));
  const canProg = $derived(my.has('programme'));
  const canTasks = $derived(my.has('tasks'));
  const canBudget = $derived(my.has('budget'));
  // Their own lines only (e.g. the electricals, or the Deacons' needs): add them, price them.
  const canLines = $derived(my.has('lines'));
  const ownLine = (l: BudgetLine) => canBudget || (canLines && mine(l) && l.status !== 'bought');
  const canTeam = $derived(my.has('team'));
  // The run sheet's workings (ready, counts, moderators' notes) stay with the team and Elders.
  const onTeam = $derived(elder || Boolean(plan.members[personId]));
  // The Treasury sees a project's budget (to check requests against it), not its other parts.
  const treasury = $derived(isTreasurer(roles));
  const treasuryView = $derived(treasury && plan.kind === 'project');
  // Follows the plan: someone added to the team (or a part opened to all) sees it at once.
  const see = $derived({
    programme: seesPart(plan, 'programme', personId, elder),
    tasks: seesPart(plan, 'tasks', personId, elder),
    budget: seesPart(plan, 'budget', personId, elder) || treasuryView,
  });
  // Gift by gift (never who gave): the Treasury, Elders and the Project lead. Others see totals.
  const seesGifts = $derived(
    plan.kind === 'project' && (elder || treasury || (plan.members[personId]?.rights ?? []).includes('lead')),
  );
  // Phones show one part at a time.
  // A project opens on its budget (and so does a plan whose programme this person cannot see).
  let tab = $state<'tasks' | 'budget'>(
    untrack(() => ((plan.kind === 'project' || !see.tasks) && see.budget ? 'budget' : 'tasks')),
  );
  const mine = (w: { whoIds: string[] }) => w.whoIds.includes(personId);
  let teamOpen = $state(false);
  let receiptsOf = $state('');
  let programme = $state<ProgrammeItem[]>([]);
  let tasks = $state<PlanTask[]>([]);
  let tasksReady = $state(false);
  let budget = $state<BudgetLine[]>([]);
  let people = $state<Map<string, { name: string; phone: string | null }>>(new Map());
  let reqStatus = $state<Record<string, RequestStatus>>({});
  let totals = $state<Totals>(totalsFrom(undefined));
  let gifts = $state<(Allocation & { id: string })[]>([]);
  // A request to the Treasury, for an old budget line or (fromTask) an item in the task tree.
  let asking = $state<(BudgetLine & { text: string; fromTask?: boolean }) | null>(null);
  let editProg = $state<ProgrammeItem | null>(null);
  let editTask = $state<PlanTask | null>(null);
  let editLine = $state<(BudgetLine & { text: string }) | null>(null);
  let spending = $state<(BudgetLine & { text: string }) | null>(null);
  let editPlan = $state<PlanDoc | null>(null);
  let sheet = $state(false);
  let reminding = $state(false);
  let remindMsg = $state('');
  let theme = $state('');
  let toast = $state('');
  let sure = $state('');
  const stops: Unsubscribe[] = [];

  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
  const nameOf = (id: string) => people.get(id)?.name;
  // The names as saved with each item (filled before the list it belongs to changes, so it needs no reactivity).
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const stored = new Map<string, string | null>();
  // The names as saved with the item (everyone can read them); worked out afresh while editing.
  const who = (w: { whoIds: string[]; whoOthers: string[]; id?: string }) =>
    (w.id && stored.get(w.id)) || whoLine(w, nameOf);
  const sorted = $derived([...programme].sort((a, b) => a.order - b.order));
  const late = $derived(new Set(overdue(tasks, today).map((t) => t.id)));
  const approvedTotal = $derived(budgetTotal(budget.filter((l) => l.status === 'approved' || l.status === 'bought')));
  const spentTotal = $derived(budget.reduce((t, l) => t + (l.spent ?? 0), 0));
  // Waiting for the Elders: priced and quoted. Lines still needing a quote are counted apart.
  const waiting = $derived(budget.filter((l) => l.status === 'proposed' && quoted(l)));
  const reminders = $derived(remindersFor(tasks, programme, budget));
  const guests = $derived(guestReminders(tasks, programme, budget));
  let copiedGuest = $state('');
  async function copyGuest(g: (typeof guests)[number]) {
    await navigator.clipboard?.writeText(reminderText(g, plan, callName(g.name) || 'friend')).catch(() => {});
    copiedGuest = g.name;
  }
  const long = (d: string) =>
    !d
      ? 'not set yet (when the resources are ready)'
      : new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        });
  const short = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 2500);
  }

  // The roll (names and phones), once.
  void getDb().then((db) =>
    stops.push(
      onSnapshot(
        collection(db, 'people'),
        (snap) =>
          (people = new Map(
            snap.docs.map((d) => [
              d.id,
              { name: String(d.get('name') ?? ''), phone: (d.get('phone') as string | null) ?? null },
            ]),
          )),
        () => {},
      ),
    ),
  );
  // Each part listened to while it can be seen (and started when it can be).
  function listen(path: string, on: (docs: QueryDocumentSnapshot[]) => void) {
    let stop: Unsubscribe | null = null;
    let gone = false;
    void getDb().then((db) => {
      if (!gone)
        stop = onSnapshot(
          collection(db, path),
          (snap) => on(snap.docs),
          () => {},
        );
    });
    return () => {
      gone = true;
      stop?.();
    };
  }
  $effect(() => {
    if (!see.programme) return;
    return listen(`plans/${plan.id}/programme`, (docs) => {
      for (const d of docs) stored.set(d.id, (d.get('who') as string | null) ?? null);
      programme = docs.map((d) => ({
        id: d.id,
        order: Number(d.get('order') ?? 0),
        time: s(d.get('time')),
        item: String(d.get('item') ?? ''),
        whoIds: list(d.get('whoIds')),
        whoOthers: list(d.get('whoOthers')).concat(
          !d.get('whoOthers') && s(d.get('who')) ? [String(d.get('who'))] : [],
        ),
        notes: s(d.get('notes')),
        ready: d.get('ready') === true,
        done: d.get('done') === true,
        doneAt: s(d.get('doneAt')),
      }));
    });
  });
  $effect(() => {
    if (!see.tasks) return;
    return listen(`plans/${plan.id}/tasks`, (docs) => {
      for (const d of docs) stored.set(d.id, (d.get('who') as string | null) ?? null);
      tasks = docs.map((d) => ({
        id: d.id,
        title: String(d.get('title') ?? ''),
        whoIds: list(d.get('whoIds')),
        whoOthers: list(d.get('whoOthers')).concat(
          !d.get('whoOthers') && s(d.get('who')) ? [String(d.get('who'))] : [],
        ),
        due: s(d.get('due')),
        done: d.get('done') === true,
        parentId: s(d.get('parentId')),
        order: Number(d.get('order') ?? 0),
        role: d.get('role') === 'programme' ? 'programme' : null,
        budget: typeof d.get('budget') === 'number' ? (d.get('budget') as number) : null,
        time: s(d.get('time')),
        confirmed: d.get('confirmed') === true,
        notes: s(d.get('notes')),
        doneTime: s(d.get('doneTime')),
        quote: s(d.get('quote')),
        status: (d.get('status') as LineStatus | undefined) ?? null,
        decidedBy: s(d.get('decidedBy')),
        spent: typeof d.get('spent') === 'number' ? (d.get('spent') as number) : null,
        requestId: s(d.get('requestId')),
        hired: d.get('hired') === true,
      }));
      tasksReady = true;
    });
  });
  // The summary on the Planner list and Home is the server's; when it no longer matches
  // the tasks here (a change made, or a date passed), the server is asked to refresh it.
  // One ask at a time; it goes ahead even if the plan is closed meanwhile, with the latest
  // summary worked out here (kept outside the component, which may be gone by then).
  let summaryAsked = '';
  let summaryTimer: ReturnType<typeof setTimeout> | null = null;
  let summaryWant: PlanSummary | null = null;
  $effect(() => {
    if (!tasksReady) return;
    const want = planSummaryFrom(tasks, { today, eventDate: plan.date || null });
    summaryWant = want;
    if (sameSummary(plan.summary, want)) return;
    const key = JSON.stringify(want);
    if (key === summaryAsked || summaryTimer) return;
    const planId = plan.id;
    summaryTimer = setTimeout(() => {
      summaryTimer = null;
      summaryAsked = JSON.stringify(summaryWant);
      void refreshPlanSummary(planId, (got) => !summaryWant || sameSummary(got, summaryWant));
    }, 2500);
  });
  $effect(() => {
    if (!see.budget) return;
    return listen(`plans/${plan.id}/budget`, (docs) => {
      for (const d of docs) stored.set(d.id, (d.get('who') as string | null) ?? null);
      budget = docs.map((d) => ({
        id: d.id,
        item: String(d.get('item') ?? ''),
        amount: Number(d.get('amount') ?? 0),
        whoIds: list(d.get('whoIds')),
        whoOthers: list(d.get('whoOthers')),
        status: (d.get('status') as LineStatus) ?? 'proposed',
        decidedBy: s(d.get('decidedBy')),
        spent: typeof d.get('spent') === 'number' ? (d.get('spent') as number) : null,
        requestId: s(d.get('requestId')),
        quote: s(d.get('quote')),
      }));
    });
  });
  // Gifts and spending, kept by the server; brought up to date when the plan is opened.
  $effect(() => {
    if (!see.budget) return;
    let stop: Unsubscribe | null = null;
    let gone = false;
    void getDb().then((db) => {
      if (!gone)
        stop = onSnapshot(
          doc(db, `plans/${plan.id}/money/totals`),
          (d) => (totals = totalsFrom(d.data())),
          () => {},
        );
    });
    if (navigator.onLine) void refreshProject(plan.id);
    return () => {
      gone = true;
      stop?.();
    };
  });
  $effect(() => {
    if (!seesGifts) return;
    return listen(`plans/${plan.id}/allocations`, (docs) => {
      gifts = docs
        .map((d) => ({ id: d.id, ...(d.data() as Allocation) }))
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    });
  });
  const GIFT_STATUS = { confirmed: 'Confirmed', pending: 'Waiting for a second Treasurer', voided: 'Voided' } as const;

  // Where each line's request to the Treasury has got to, kept up to date (for those who may see it).
  const requestIds = $derived(
    [...new Set([...budget, ...tasks].map((b) => b.requestId).filter((x): x is string => !!x))].sort().join(','),
  );
  $effect(() => {
    const ids = requestIds ? requestIds.split(',') : [];
    const offs: (() => void)[] = [];
    let gone = false;
    void getDb().then((db) => {
      for (const id of ids)
        if (!gone)
          offs.push(
            onSnapshot(
              doc(db, 'expenseRequests', id),
              (r) => {
                if (r.exists()) reqStatus = { ...reqStatus, [id]: r.get('status') as RequestStatus };
              },
              () => {},
            ),
          );
    });
    return () => {
      gone = true;
      offs.forEach((o) => o());
    };
  });
  onDestroy(() => stops.forEach((x) => x()));

  // An event made before Check-In knew of the Planner (or changed elsewhere): its activity is
  // brought into step when someone who may change the details opens it.
  $effect(() => {
    if (!canDetails || plan.kind === 'project' || !navigator.onLine) return;
    const want = {
      name: plan.title.trim().slice(0, 80),
      date: plan.date,
      startTime: plan.startTime,
      endTime: plan.endTime,
    };
    void getDb().then(async (db) => {
      const a = await getDoc(doc(db, 'activities', planActivityId(plan.id))).catch(() => null);
      if (!a) return;
      const same =
        a.exists() &&
        a.get('name') === want.name &&
        a.get('date') === want.date &&
        (a.get('startTime') ?? null) === (want.startTime || null) &&
        (a.get('endTime') ?? null) === (want.endTime || null);
      if (!same) await syncPlanActivity(await syncFor(uid), plan);
    });
  });

  async function put(path: string, data: Record<string, unknown>, label: string) {
    const sync = await syncFor(uid);
    await sync.submit({ path: `plans/${plan.id}/${path}`, data, label });
  }
  async function remove(path: string, key: string) {
    if (sure !== key) {
      sure = key;
      return say('Tap ✕ again to remove it');
    }
    sure = '';
    // Through the outbox, so it also works with no signal (sent when it returns).
    const sync = await syncFor(uid);
    await sync.submit({ path: `plans/${plan.id}/${path}`, data: {}, delete: true, label: `Remove from ${plan.title}` });
  }
  const whoData = (w: { whoIds: string[]; whoOthers: string[]; id?: string }) => {
    // Fresh names from the roll; those who cannot read the roll keep the saved ones.
    const fresh = whoLine(w, nameOf);
    const line = fresh.includes('…') && w.id ? (stored.get(w.id) ?? fresh) : fresh;
    return { whoIds: w.whoIds, whoOthers: w.whoOthers, who: line.slice(0, 300) || null };
  };

  // ---- Programme ----
  // Everything an item keeps, so a change to one part never drops another.
  const itemData = (p: ProgrammeItem, change: Partial<ProgrammeItem> = {}) => {
    const x = { ...p, ...change };
    return {
      order: x.order,
      time: x.time || null,
      item: x.item.trim().slice(0, 200),
      notes: x.notes?.trim().slice(0, 500) || null,
      ready: x.ready === true,
      done: x.done === true,
      doneAt: x.done ? x.doneAt || null : null,
      ...whoData(x),
    };
  };
  async function saveItem(e: SubmitEvent) {
    e.preventDefault();
    const p = editProg!;
    if (!p.item.trim()) return;
    await put(`programme/${p.id || crypto.randomUUID().slice(0, 12)}`, itemData(p), `Programme: ${p.item}`);
    editProg = null;
  }
  // The moderators' run sheet: confirmed ready before the day, ticked off as it happens.
  const sheetNow = $derived(runSheet(programme));
  // Church time (Lusaka), whatever the phone's own clock zone.
  const clock = () => churchTime(Date.now());
  async function setReady(p: ProgrammeItem) {
    await put(`programme/${p.id}`, itemData(p, { ready: !p.ready }), `Ready: ${p.item}`);
  }
  async function setDone(p: ProgrammeItem) {
    await put(
      `programme/${p.id}`,
      itemData(p, { done: !p.done, doneAt: p.done ? null : clock() }),
      `${p.done ? 'Not done' : 'Done'}: ${p.item}`,
    );
  }
  async function move(p: ProgrammeItem, dir: -1 | 1) {
    const i = sorted.indexOf(p);
    const other = sorted[i + dir];
    if (!other) return;
    // Renumbered first (10, 20, 30…), so two items with the same number still swap.
    const order = renumber(sorted);
    order.set(p.id, order.get(other.id)!);
    order.set(other.id, (i + 1) * 10);
    for (const x of sorted)
      if (order.get(x.id) !== x.order)
        await put(`programme/${x.id}`, itemData(x, { order: order.get(x.id)! }), `Move ${x.item}`);
  }

  // ---- Tasks (WBS) ----
  const hasChildren = (id: string) => Boolean(id) && tasks.some((x) => x.parentId === id);
  const taskData = (t: PlanTask, done = t.done) => ({
    title: t.title.trim().slice(0, 200),
    due: t.due || null,
    done,
    doneBy: done ? name.slice(0, 120) || null : null,
    doneAt: done ? today : null,
    doneTime: done ? t.doneTime || clock() : null,
    parentId: t.parentId || null,
    order: Math.round(t.order ?? 0),
    role: t.role === 'programme' ? 'programme' : null,
    // MS Project rule: summary nodes sum their children, so they never keep a manual budget.
    budget: hasChildren(t.id) ? null : (t.budget ?? null),
    time: t.time || null,
    confirmed: t.confirmed === true,
    notes: t.notes?.trim().slice(0, 500) || null,
    quote: t.quote?.trim().slice(0, 300) || null,
    status: t.status ?? 'proposed',
    decidedBy: t.decidedBy ?? null,
    spent: t.spent ?? null,
    requestId: t.requestId ?? null,
    hired: t.hired === true,
    ...whoData(t),
  });
  // A tick changes only itself (so whoever it is given to may tick it, on any task).
  async function tick(t: PlanTask, change: Record<string, unknown>, label: string) {
    const sync = await syncFor(uid);
    await sync.submit({ path: `plans/${plan.id}/tasks/${t.id}`, data: change, merge: true, label });
  }
  async function toggle(t: PlanTask) {
    const d = !t.done;
    await tick(
      t,
      { done: d, doneBy: d ? name.slice(0, 120) || null : null, doneAt: d ? today : null },
      `${d ? 'Done' : 'Not done'}: ${t.title}`,
    );
  }
  async function toggleConfirmed(t: PlanTask) {
    await tick(t, { confirmed: !t.confirmed }, `${t.confirmed ? 'Not confirmed' : 'Confirmed'}: ${t.title}`);
  }
  async function saveLeaf(t: PlanTask, change: Record<string, unknown>, label: string) {
    const next: Record<string, unknown> = { ...change };
    if (next.done === true) {
      next.doneBy = name.slice(0, 120) || null;
      next.doneAt = today;
      next.doneTime = clock();
    } else if (next.done === false) {
      next.doneBy = null;
      next.doneAt = null;
      next.doneTime = null;
    }
    if (next.status === 'approved') next.decidedBy = name.slice(0, 120) || 'Elder';
    await tick(t, next, label);
  }
  // The tree of tasks, background rollups, scoped "My part" filter, and active Intelligent Details Card.
  const tree = $derived(taskTree(tasks));
  const progress = $derived(planProgress(tasks));
  // All tasks, or just this person's part (their items and everything under a task they own).
  let taskScope = $state<'all' | 'mine'>('all');
  const planRollup = $derived(rollupPlan(tasks, { today, eventDate: plan.date || null }));
  // For a project: what the approved items and lines still need beyond the gifts confirmed.
  const stillNeeded = $derived(Math.max(0, approvedTotal + planRollup.approved - totals.confirmed));
  const myScoped = $derived(assignedTasksFor(tasks, personId));
  const visibleTree = $derived(taskScope === 'mine' && myScoped.length ? taskTree(myScoped) : tree);
  let activeNodeId = $state<string | null>(null);
  function findNode(nodes: readonly TaskNode[], id: string): TaskNode | null {
    for (const n of nodes) {
      if (n.task.id === id) return n;
      const hit = findNode(n.children, id);
      if (hit) return hit;
    }
    return null;
  }
  const activeNode = $derived(activeNodeId ? findNode(tree, activeNodeId) : null);
  const activeTrail = $derived.by((): PlanTask[] => {
    if (!activeNode) return [];
    const out: PlanTask[] = [];
    let pid = activeNode.task.parentId;
    while (pid && out.length < 6) {
      const p = tasks.find((x) => x.id === pid);
      if (!p) break;
      out.unshift(p);
      pid = p.parentId;
    }
    return out;
  });
  const healthText: Record<typeof planRollup.health, string> = {
    'on-track': 'On track',
    attention: 'Needs attention',
    blocked: 'Blocked',
  };
  // ---- The cards: the tree shown one level at a time ----
  // The card opened (null: the plan's own tasks). A card with items opens to show them as cards;
  // an item without any opens its details card.
  let focusId = $state<string | null>(null);
  const focusNode = $derived(focusId ? (findNode(visibleTree, focusId) ?? findNode(tree, focusId)) : null);
  const ancestorsOf = (id: string | null | undefined): PlanTask[] => {
    const out: PlanTask[] = [];
    let pid = id ? tasks.find((x) => x.id === id)?.parentId : null;
    while (pid && out.length < 6) {
      const p = tasks.find((x) => x.id === pid);
      if (!p) break;
      out.unshift(p);
      pid = p.parentId;
    }
    return out;
  };
  const focusTrail = $derived(ancestorsOf(focusNode?.task.id));
  const level = $derived(focusNode ? focusNode.children : visibleTree);
  // Shown as cards: a task with items is a card of its own; items side by side with no items
  // under them share one card (a plain list).
  const levelCards = $derived.by(() => {
    const out: ({ kind: 'card'; node: TaskNode } | { kind: 'list'; nodes: TaskNode[] })[] = [];
    for (const n of level) {
      const last = out.at(-1);
      if (n.children.length) out.push({ kind: 'card', node: n });
      else if (last?.kind === 'list') last.nodes.push(n);
      else out.push({ kind: 'list', nodes: [n] });
    }
    return out;
  });
  const PREVIEW = 6;
  let tasksTop = $state<HTMLElement | null>(null);
  function openNode(n: TaskNode) {
    if (n.children.length) {
      focusId = n.task.id;
      tasksTop?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else activeNodeId = n.task.id;
  }
  function goTo(id: string | null) {
    focusId = id;
    tasksTop?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  // Who may add an item under a card: those who keep the tasks, or a budget contributor on their own.
  const canAdd = (n: TaskNode) => n.depth < MAX_TASK_DEPTH - 1 && (canTasks || (canLines && mine(n.task)));
  // One line about an item: who, its price and where that stands, time, when by.
  function itemLine(n: TaskNode): string {
    const t = n.task;
    const money = branchBudget(n);
    const st = t.status ?? 'proposed';
    return [
      who(t) || null,
      money
        ? `${kwacha(money)}${n.children.length ? '' : ` · ${st === 'bought' ? (t.hired ? 'Hired' : 'Bought') : LINE_STATUS[st]}`}`
        : null,
      t.time ? `${t.time}` : null,
      t.due ? `by ${short(t.due)}` : null,
      !n.children.length && t.confirmed && !t.done ? '✓ Ready' : null,
      late.has(t.id) && !n.children.length ? 'late' : null,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  let budgetText = $state('');
  function openTask(t: PlanTask | null, parent: PlanTask | null = null) {
    if (t) {
      editTask = { ...t };
      budgetText = t.budget ? String(t.budget) : '';
      return;
    }
    const siblings = tasks.filter((x) => (x.parentId ?? null) === (parent?.id ?? null));
    editTask = {
      id: '',
      title: '',
      // A budget contributor's own item (the Deacons' candles, say) is given to them.
      whoIds: canTasks ? [] : [personId],
      whoOthers: [],
      due: '',
      done: false,
      parentId: parent?.id ?? null,
      order: Math.max(0, ...siblings.map((x) => x.order ?? 0)) + 10,
      budget: null,
      time: null,
      confirmed: false,
    };
    budgetText = '';
  }
  // Where an item can go: the top, or under a task that is not in its own branch, within three levels.
  const placesFor = (t: PlanTask) => {
    const own = t.id ? branchIds(tasks, t.id) : [];
    const depthOf = (id: string | null | undefined): number => {
      let d = 0;
      let cur = tasks.find((x) => x.id === id);
      while (cur?.parentId && d < 5) {
        d++;
        cur = tasks.find((x) => x.id === cur!.parentId);
      }
      return d;
    };
    return tasks.filter((x) => !own.includes(x.id) && depthOf(x.id) < MAX_TASK_DEPTH - 1);
  };
  async function saveTask(e: SubmitEvent) {
    e.preventDefault();
    const t = editTask!;
    if (!t.title.trim()) return;
    const money = budgetText.trim() ? parseAmount(budgetText) : null;
    if (budgetText.trim() && money === null) return say('Enter the budget in kwacha, e.g. 150');
    await put(
      `tasks/${t.id || crypto.randomUUID().slice(0, 12)}`,
      taskData({ ...t, budget: money }),
      `Task: ${t.title}`,
    );
    editTask = null;
  }
  async function removeBranch(t: PlanTask): Promise<boolean> {
    const ids = branchIds(tasks, t.id);
    if (sure !== `t-${t.id}`) {
      sure = `t-${t.id}`;
      say(
        ids.length > 1
          ? `Tap Remove again to remove it and its ${ids.length - 1} item(s)`
          : 'Tap Remove again to remove it',
      );
      return false;
    }
    sure = '';
    const sync = await syncFor(uid);
    for (const id of ids.reverse())
      await sync.submit({
        path: `plans/${plan.id}/tasks/${id}`,
        data: {},
        delete: true,
        label: `Remove from ${plan.title}`,
      });
    return true;
  }

  // ---- Budget ----
  const lineData = (l: BudgetLine, change: Partial<BudgetLine> = {}) => {
    const x = { ...l, ...change };
    return {
      item: x.item.trim().slice(0, 200),
      amount: x.amount,
      status: x.status,
      decidedBy: x.decidedBy,
      spent: x.spent,
      requestId: x.requestId,
      quote: x.quote?.trim().slice(0, 300) || null,
      ...whoData(x),
    };
  };
  async function saveLine(e: SubmitEvent) {
    e.preventDefault();
    const l = editLine!;
    const amount = l.text.trim() ? parseAmount(l.text) : 0;
    if (!l.item.trim() || amount === null) return;
    // Someone keeping only their own lines stays named on them.
    if (!canBudget && !l.whoIds.includes(personId)) l.whoIds = [personId, ...l.whoIds];
    // A new estimate goes back to the Elders for approval (any change, for one's own lines).
    const back =
      !elder && l.id && l.status !== 'proposed' && (!canBudget || amount !== budget.find((b) => b.id === l.id)?.amount);
    await put(
      `budget/${l.id || crypto.randomUUID().slice(0, 12)}`,
      lineData(l, { amount, ...(back ? { status: 'proposed' as const, decidedBy: null } : {}) }),
      `Budget: ${l.item}`,
    );
    editLine = null;
  }
  async function decide(l: BudgetLine, status: 'approved' | 'rejected') {
    await put(`budget/${l.id}`, lineData(l, { status, decidedBy: name.slice(0, 120) || null }), `Budget: ${l.item}`);
  }
  async function approveAll() {
    for (const l of waiting) await decide(l, 'approved');
    say(`${waiting.length} approved`);
  }
  async function saveSpent(e: SubmitEvent) {
    e.preventDefault();
    const l = spending!;
    const spent = parseAmount(l.text);
    if (spent === null) return;
    await put(
      `budget/${l.id}`,
      { ...lineData(l, { status: 'bought', spent }), who: stored.get(l.id) ?? null },
      `Bought: ${l.item}`,
    );
    spending = null;
  }
  // Asking the Treasury for money against an approved line: up to the line, with what
  // was asked against it already (and, for a project, the gifts confirmed) in view.
  const askCheck = $derived.by(() => {
    if (!asking) return null;
    const amount = parseAmount(asking.text) ?? 0;
    return { amount, ...checkRequest(amount, asking, totals, false) };
  });
  function openAsk(l: BudgetLine, fromTask = false) {
    const left = Math.max(0, Math.round((l.amount - (totals.requested[l.id] ?? 0)) * 100) / 100);
    asking = { ...l, text: left ? String(left) : '', fromTask };
  }
  // An approved item in the tree, asked for like a budget line.
  function openAskTask(t: PlanTask) {
    openAsk(
      {
        id: t.id,
        item: t.title,
        amount: t.budget ?? 0,
        whoIds: t.whoIds,
        whoOthers: t.whoOthers,
        status: t.status ?? 'approved',
        decidedBy: t.decidedBy ?? null,
        spent: t.spent ?? null,
        requestId: t.requestId ?? null,
        quote: t.quote ?? null,
      },
      true,
    );
  }
  async function askTreasury(e: SubmitEvent) {
    e.preventDefault();
    const l = asking!;
    const amount = parseAmount(l.text);
    if (amount === null) return say('Enter the amount in kwacha');
    if (amount > l.amount) return say(`No more than the approved ${kwacha(l.amount)}`);
    if (askCheck?.overLine) return say('With what was asked already, this goes past the approved line');
    const id = requestNumber(today);
    const sync = await syncFor(uid);
    await sync.submit({
      path: `expenseRequests/${id}`,
      data: {
        purpose: `${plan.title}: ${l.item}`.slice(0, 200),
        amount,
        neededBy: plan.date >= today ? plan.date : null,
        department: 'Planner',
        fund: plan.kind === 'project' ? plan.fund || null : null,
        requesterName: name.slice(0, 120),
        date: today,
        planId: plan.id,
        budgetLineId: l.id,
        lineAmount: l.amount,
        ...(l.fromTask ? { fromTask: true } : {}),
        status: 'submitted',
      },
      byFields: ['requestedBy'],
      stamp: ['createdAt'],
      label: `Expense request ${id}`,
    });
    notifyOthers('expense', id);
    void refreshProject(plan.id, `expenseRequests/${id}`);
    if (l.fromTask) {
      const t = tasks.find((x) => x.id === l.id);
      if (t) await tick(t, { requestId: id }, `Treasury: ${l.item}`);
    } else await put(`budget/${l.id}`, lineData(l, { requestId: id }), `Budget: ${l.item}`);
    reqStatus = { ...reqStatus, [id]: 'submitted' };
    asking = null;
    say(`Sent to the Treasury as ${id}`);
  }

  // ---- Reminders ----
  async function remindInApp() {
    remindMsg = 'Sending…';
    try {
      const [{ httpsCallable }, { getFns }] = await Promise.all([
        import('firebase/functions'),
        import('../../lib/firebase'),
      ]);
      const r = await httpsCallable<unknown, { people: number; phones: number }>(
        await getFns(),
        'remindPlan',
      )({
        planId: plan.id,
      });
      remindMsg = `Sent to ${r.data.phones} phone${r.data.phones === 1 ? '' : 's'} (of ${r.data.people} people with something to do). For the others, use WhatsApp below.`;
    } catch (e) {
      remindMsg = navigator.onLine
        ? `Could not send: ${(e as Error).message}`
        : 'Sending reminders needs the internet.';
    }
  }

  // ---- The plan itself ----
  async function savePlan(e: SubmitEvent) {
    e.preventDefault();
    const p = editPlan!;
    // A project's target date can wait until its resources are known.
    if (!p.title.trim() || (!p.date && p.kind !== 'project')) return;
    const sync = await syncFor(uid);
    await sync.submit({
      path: `plans/${plan.id}`,
      data: {
        title: p.title.trim().slice(0, 120),
        date: p.date || null,
        startTime: p.startTime || null,
        endTime: p.endTime || null,
        location: p.location?.trim() || null,
        description: p.description?.trim() || null,
        team: p.team?.trim() || null,
        status: p.status,
        ...(p.kind === 'project' ? { fund: p.fund?.trim().slice(0, 60) || null } : {}),
      },
      merge: true,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Plan: ${p.title}`,
    });
    await syncPlanActivity(sync, {
      id: plan.id,
      kind: plan.kind,
      title: p.title,
      date: p.date,
      startTime: p.startTime || null,
      endTime: p.endTime || null,
    });
    editPlan = null;
  }
  // The programme is the task marked as the Order of Service (older plans keep their own list),
  // and the budget is gathered from the priced items in the tasks.
  const progTree = $derived(programmeFromTree(tasks));
  const treeProgTitle = $derived(progTree.branch?.title ?? 'Programme');
  // The moderators (the programme right) tick and confirm everything in the programme's branch.
  const progIds = $derived(new Set(progTree.branch ? branchIds(tasks, progTree.branch.id) : []));
  const canTick = (t: PlanTask) => canTasks || mine(t) || (canProg && progIds.has(t.id));
  // The run sheet: the programme's own items (a rota's names are ticked in the tasks).
  const treeProg = $derived(progTree.lines.filter((l) => !l.names.length).map((l) => l.task));
  const useTreeProg = $derived(progTree.lines.length > 0 && sorted.length === 0);
  const budgetGroups = $derived(pricedByBranch(tasks));
  const sheetItems = $derived(
    useTreeProg
      ? progTree.lines.map((l) => ({
          time: l.task.time ?? null,
          item: l.task.title,
          who: (l.names.length ? l.names.join(', ') : who(l.task)) || null,
        }))
      : sorted.map((p) => ({ time: p.time, item: p.item, who: who(p) || null })),
  );
  const liveRunItems = $derived(
    useTreeProg
      ? treeProg.map((t) => ({
          id: t.id,
          time: t.time ?? null,
          title: t.title,
          who: who(t),
          ready: t.confirmed === true,
          done: t.done,
          doneTime: t.doneTime ?? null,
          notes: t.notes ?? null,
        }))
      : sorted.map((p) => ({
          id: p.id,
          time: p.time,
          title: p.item,
          who: who(p),
          ready: p.ready === true,
          done: p.done === true,
          doneTime: p.doneAt ?? null,
          notes: p.notes,
        })),
  );
  // Pacing only on the day itself (and the morning after, for an overnight programme).
  const runDay = $derived(
    Boolean(plan.date) &&
      (today === plan.date ||
        (today === addDays(plan.date, 1) && Boolean(plan.endTime && plan.startTime && plan.endTime < plan.startTime))),
  );
  const pacing = $derived(runDay ? runSheetPacing(liveRunItems) : null);
  const upNextId = $derived(liveRunItems.find((x) => !x.done)?.id ?? null);
  const upNext = $derived(upNextId ? (liveRunItems.find((x) => x.id === upNextId) ?? null) : null);
  const treeProgSheet = $derived(runSheet(treeProg.map((t) => ({ ready: t.confirmed, done: t.done }))));
  async function publish() {
    if (!plan.date) return say('Give it a date first (Details)');
    const sync = await syncFor(uid);
    await sync.submit({
      path: `programmes/${plan.id}`,
      data: {
        title: plan.title,
        date: plan.date,
        startTime: plan.startTime,
        endTime: plan.endTime,
        location: plan.location,
        theme: theme.trim().slice(0, 300) || null,
        items: sheetItems,
      },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Publish programme: ${plan.title}`,
    });
    // On Home's calendar, with the programme to open.
    await sync.submit({
      path: `events/plan-${plan.id}`,
      data: {
        title: plan.title,
        date: plan.date,
        endDate: null,
        startTime: plan.startTime,
        endTime: plan.endTime,
        location: plan.location,
        description: plan.description,
        programmeId: plan.id,
      },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Calendar: ${plan.title}`,
    });
    say('Published: everyone sees it on Home’s calendar');
  }
</script>

<section class="plan" aria-labelledby="plan-title">
  <div class="bar">
    <button class="btn" onclick={onback}>‹ All plans</button>
    <span class="grow"></span>
    <button class="btn" onclick={() => (teamOpen = true)}>
      <Icon name="team" size={18} /> Team ({Object.keys(plan.members).length})
    </button>
    {#if canTeam}<button class="btn" onclick={() => (reminding = true)}>
        <Icon name="bell" size={18} /> Send reminders
      </button>{/if}
    {#if see.programme}<button class="btn" onclick={() => (sheet = true)}>
        <Icon name="programme" size={18} /> Programme sheet
      </button>{/if}
  </div>

  <header class="head">
    <h2 id="plan-title">{plan.title}</h2>
    {#if plan.kind === 'project'}<p class="kind">Project{plan.fund ? ` · ${plan.fund}` : ''}</p>{/if}
    <p>
      {plan.kind === 'project' ? 'Target date: ' : ''}{long(plan.date)}{plan.startTime
        ? ` · ${plan.startTime}${plan.endTime ? `–${plan.endTime}` : ''}`
        : ''}{plan.location ? ` · ${plan.location}` : ''}
    </p>
    <p class="muted">
      <b>{countdown(plan.date, today)}</b>{see.tasks
        ? ` · ${progress.pct}% done (${progress.done} of ${progress.total} tasks)${late.size ? ` · ${late.size} late` : ''}`
        : ''}{see.budget ? ` · approved ${kwacha(approvedTotal + planRollup.approved)}` : ''}
    </p>
    {#if plan.members[personId]}<p class="mine">You are on the team: {plan.members[personId]!.role}</p>{/if}
    {#if see.tasks && tasks.length}
      <div class="health-bar" data-testid="plan-health">
        <span class="hpill h-{planRollup.health}">{healthText[planRollup.health]}</span>
        {#if planRollup.est > 0}
          <span class="hpill">Tasks budget {kwacha(planRollup.est)}</span>
        {/if}
        {#each planRollup.blockers.slice(0, 3) as b (b.kind)}
          <button
            type="button"
            class="hchip"
            onclick={() => {
              tab = 'tasks';
              if (b.taskIds[0]) activeNodeId = b.taskIds[0];
            }}
          >
            {b.label} ›
          </button>
        {/each}
      </div>
    {/if}
    {#if plan.description}<p class="desc">{plan.description}</p>{/if}
    {#if canDetails}
      <div class="acts">
        <button class="btn small" onclick={() => (editPlan = { ...plan })}>
          <Icon name="edit" size={18} /> Details
        </button>
      </div>
    {/if}
  </header>

  {#snippet locked(title: string)}
    <section class="card locked part-{title.toLowerCase()}">
      <h3>{title}</h3>
      <p class="muted"><Icon name="lock" size={16} /> For the team.</p>
    </section>
  {/snippet}

  <div class="tabs" role="tablist" aria-label="Parts of the plan">
    {#each [['tasks', 'Tasks'], ['budget', 'Budget']] as [k, label] (k)}
      <button role="tab" aria-selected={tab === k} class:on={tab === k} onclick={() => (tab = k as typeof tab)}>
        {label}
      </button>
    {/each}
  </div>

  <div class="parts" data-tab={tab}>
    <!-- The programme is a branch of the tasks; on the team, its run sheet sits above them. -->
    {#if see.tasks && (onTeam || elder) && (sorted.length || useTreeProg) && !focusNode}
      <section class="card part-tasks" aria-labelledby="prog-title">
        <h3 id="prog-title">Run sheet{useTreeProg ? ` · ${treeProgTitle}` : ' · Programme'}</h3>
        {#if onTeam || elder}
          {@const rs = useTreeProg ? treeProgSheet : sheetNow}
          <div class="run-top">
            <p class="muted" data-testid="run-sheet">
              {rs.ready} of {rs.total} confirmed ready · {rs.done} done
            </p>
            {#if pacing?.label}
              <span class="pace p-{pacing.status}" data-testid="run-pacing">{pacing.label}</span>
            {/if}
          </div>
          {#if upNext && (useTreeProg ? canProg || canTasks || mine(treeProg.find((t) => t.id === upNext.id) ?? { whoIds: [] }) : canProg)}
            <div class="up-next" data-testid="up-next">
              <div class="un-head">
                <span class="un-kicker">Up next</span>
                {#if !upNext.ready}<span class="un-warn">Not confirmed ready</span>{/if}
              </div>
              <div class="un-body">
                <span>
                  {#if upNext.time}<b>{upNext.time}</b> ·
                  {/if}<b>{upNext.title}</b>{#if upNext.who}<span class="muted"> · {upNext.who}</span>{/if}
                </span>
                <span class="un-acts">
                  {#if useTreeProg}
                    {@const target = treeProg.find((t) => t.id === upNext.id)}
                    {#if target}
                      {#if !target.confirmed}
                        <button type="button" class="btn small" onclick={() => toggleConfirmed(target)}>✓ Ready</button>
                      {/if}
                      <button
                        type="button"
                        class="btn btn-primary small"
                        onclick={() => saveLeaf(target, { done: true }, `Done: ${target.title}`)}
                      >
                        ✓ Done
                      </button>
                    {/if}
                  {:else}
                    {@const target = sorted.find((p) => p.id === upNext.id)}
                    {#if target}
                      {#if !target.ready}
                        <button type="button" class="btn small" onclick={() => setReady(target)}>✓ Ready</button>
                      {/if}
                      <button type="button" class="btn btn-primary small" onclick={() => setDone(target)}>
                        ✓ Done
                      </button>
                    {/if}
                  {/if}
                </span>
              </div>
            </div>
          {/if}
        {/if}
        <ol class="prog">
          {#each sorted as p, i (p.id)}
            <li data-testid="programme-item" class:done={p.done}>
              {#if canProg}
                <label class="tick-hit">
                  <input
                    type="checkbox"
                    class="tick"
                    checked={p.done}
                    onchange={() => setDone(p)}
                    aria-label="{p.item}: done"
                  />
                </label>
              {:else if p.done}<span class="tick-done" aria-label="Done">✓</span>{/if}
              <span class="time">{p.time ?? ''}</span>
              <span class="what">
                <b>{p.item}</b>{#if who(p)}<span class="muted">{` · ${who(p)}`}</span>{/if}
                {#if p.done}<span class="badge ok">Done{p.doneAt ? ` ${p.doneAt}` : ''}</span>{:else if canProg}<button
                    class="chip"
                    class:on={p.ready}
                    aria-pressed={p.ready}
                    onclick={() => setReady(p)}
                  >
                    {p.ready ? '✓ Ready' : 'Not confirmed'}
                  </button>{:else if onTeam && p.ready}<span class="badge">Ready</span>{/if}
                {#if onTeam && p.notes}<br /><span class="muted note">{p.notes}</span>{/if}
              </span>
              {#if canProg}<span class="tools">
                  <button onclick={() => move(p, -1)} disabled={i === 0} aria-label="Move {p.item} up">▲</button>
                  <button onclick={() => move(p, 1)} disabled={i === sorted.length - 1} aria-label="Move {p.item} down">
                    ▼
                  </button>
                  <button onclick={() => (editProg = { ...p })} aria-label="Edit {p.item}">
                    <Icon name="edit" size={18} />
                  </button>
                  <button class="x" onclick={() => remove(`programme/${p.id}`, p.id)} aria-label="Remove {p.item}">
                    ✕
                  </button>
                </span>{/if}
            </li>
          {/each}
        </ol>
        {#if useTreeProg}<p class="muted">Its items are ticked in the tasks below, or here as they come up.</p>{/if}
      </section>
    {/if}

    {#if !see.tasks}{@render locked('Tasks')}{:else}
      <section class="card part-tasks" aria-labelledby="task-title">
        <h3 id="task-title">Tasks ({progress.done}/{progress.total})</h3>
        {#if progress.total}
          <div class="progress" data-testid="task-progress">
            <div class="bar-out" aria-hidden="true"><div class="bar-in" style="width: {progress.pct}%"></div></div>
            <span><b>{progress.pct}%</b> done · {progress.done} of {progress.total} tasks</span>
          </div>
        {/if}
        {#if onTeam && myScoped.length}
          <div class="scope-bar" role="group" aria-label="Task scope">
            <button type="button" class:on={taskScope === 'all'} onclick={() => (taskScope = 'all')}>
              All tasks ({tasks.length})
            </button>
            <button type="button" class:on={taskScope === 'mine'} onclick={() => (taskScope = 'mine')}>
              My part ({myScoped.length})
            </button>
          </div>
        {/if}
        {#snippet itemRow(c: TaskNode)}
          {@const cp = progressOf(c)}
          <li data-testid="task" class:done={c.children.length ? cp.total > 0 && cp.pct === 100 : c.task.done}>
            {#if c.children.length}
              <span class="sub-ic" aria-hidden="true">▸</span>
            {:else}
              <input
                type="checkbox"
                checked={c.task.done}
                onchange={() => toggle(c.task)}
                disabled={!canTick(c.task)}
                aria-label="{c.task.title}: done"
              />
            {/if}
            <button type="button" class="tc-row" onclick={() => openNode(c)}>
              <span class="ttitle">{c.task.title}</span>
              {#if itemLine(c)}<span class="muted tmeta">{itemLine(c)}</span>{/if}
            </button>
            {#if c.children.length}
              <span class="pct" data-testid="branch-progress">{cp.pct}% · {cp.done}/{cp.total}</span>
            {/if}
          </li>
        {/snippet}
        {#snippet taskCard(n: TaskNode)}
          {@const t = n.task}
          {@const p = progressOf(n)}
          {@const leaf = !n.children.length}
          <article
            class="tcard"
            class:done={leaf ? t.done : p.total > 0 && p.pct === 100}
            class:prog={t.role === 'programme'}
            data-testid="task-card"
          >
            {#if !leaf}
              <div class="tc-head">
                <button type="button" class="tc-title" onclick={() => openNode(n)}>
                  <span class="ttitle">{t.title}</span>
                  <span class="pct" data-testid="branch-progress">{p.pct}% · {p.done}/{p.total}</span>
                </button>
                {#if canTasks}
                  <button class="icon" onclick={() => openTask(t)} aria-label="Edit {t.title}">
                    <Icon name="edit" size={18} />
                  </button>
                {/if}
              </div>
              <div class="bar-out" aria-hidden="true"><div class="bar-in" style="width: {p.pct}%"></div></div>
              {#if itemLine(n)}<p class="muted tmeta">{itemLine(n)}</p>{/if}
              <ul class="tc-items">
                {#each n.children.slice(0, PREVIEW) as c (c.task.id)}{@render itemRow(c)}{/each}
              </ul>
              {#if n.children.length > PREVIEW}
                <button type="button" class="link-more" onclick={() => openNode(n)}>
                  Show all {n.children.length} ›
                </button>
              {/if}
            {/if}
            {#if canAdd(n) && !leaf}
              <button class="btn small add" onclick={() => openTask(null, t)} aria-label="Add an item under {t.title}">
                + Item
              </button>
            {/if}
          </article>
        {/snippet}
        <div bind:this={tasksTop}></div>
        {#if focusNode}
          <nav class="crumbs" aria-label="Where you are">
            <button type="button" class="btn small" onclick={() => goTo(focusNode.task.parentId ?? null)}>
              ‹ Back
            </button>
            <button type="button" class="crumb" onclick={() => goTo(null)}>{plan.title}</button>
            {#each focusTrail as a (a.id)}
              <span aria-hidden="true">›</span>
              <button type="button" class="crumb" onclick={() => goTo(a.id)}>{a.title}</button>
            {/each}
          </nav>
          {@const fp = progressOf(focusNode)}
          <div class="focus-head" data-testid="focus">
            <div class="tc-head">
              <h4>{focusNode.task.title}</h4>
              <button type="button" class="btn small" onclick={() => (activeNodeId = focusNode.task.id)}>
                Details
              </button>
            </div>
            <div class="bar-out" aria-hidden="true"><div class="bar-in" style="width: {fp.pct}%"></div></div>
            <p class="muted">
              {fp.pct}% done · {fp.done} of {fp.total}{itemLine(focusNode) ? ` · ${itemLine(focusNode)}` : ''}
            </p>
          </div>
        {/if}
        <div class="cards">
          {#each levelCards as g, gi (g.kind === 'card' ? g.node.task.id : `list-${gi}`)}
            {#if g.kind === 'card'}{@render taskCard(g.node)}{:else}
              <article class="tcard" data-testid="task-card">
                <ul class="tc-items">
                  {#each g.nodes as c (c.task.id)}{@render itemRow(c)}{/each}
                </ul>
              </article>
            {/if}
          {/each}
        </div>
        {#if !level.length}<p class="muted">No items yet.</p>{/if}
        {#if focusNode ? canAdd(focusNode) : canTasks}
          <button class="btn small" onclick={() => openTask(null, focusNode?.task ?? null)}>
            {focusNode ? '+ Item' : '+ Task'}
          </button>
        {/if}
      </section>
    {/if}

    {#if !see.budget}{@render locked('Budget')}{:else}
      <section class="card part-budget" aria-labelledby="bud-title">
        <h3 id="bud-title">Budget · {kwacha(budgetTotal(budget) + planRollup.est)}</h3>
        <!-- A summary of the priced items in the tasks; prices are entered on the items themselves. -->
        <div class="wbs-bud" data-testid="wbs-budget-lens">
          <p class="muted wb-sum">
            Estimated {kwacha(planRollup.est)} · Approved {kwacha(planRollup.approved)}{planRollup.spent
              ? ` · Spent ${kwacha(planRollup.spent)}`
              : ''}{planRollup.waitingApprovalCount
              ? ` · ${planRollup.waitingApprovalCount} waiting for the Elders`
              : ''}
          </p>
          {#if !budgetGroups.length}
            <p class="muted">
              No prices yet. Open an item in Tasks to give its price; it shows here, for the Elders to approve.
            </p>
          {/if}
          {#each budgetGroups as g (g.top.id)}
            <section class="wb-group" data-testid="budget-group">
              <button type="button" class="wb-head" onclick={() => (activeNodeId = g.top.id)}>
                <b>{g.top.title}</b>
                <span class="muted">{kwacha(g.est)}{g.approved ? ` · approved ${kwacha(g.approved)}` : ''}</span>
              </button>
              <ul>
                {#each g.items as t (t.id)}
                  {@const st = t.status ?? 'proposed'}
                  <li>
                    <button type="button" class="wb-row" onclick={() => (activeNodeId = t.id)}>
                      <span>
                        <b>{t.title}</b>{#if who(t)}<span class="muted"> · {who(t)}</span>{/if}
                        {#if t.quote}<br /><span class="muted">{t.quote}</span>{/if}
                      </span>
                      <span class="wb-right">
                        <b>{kwacha(t.budget ?? 0)}</b>
                        <span class="badge" class:ok={st === 'approved' || st === 'bought'}>
                          {st === 'bought' ? (t.hired ? 'Hired' : 'Bought') : LINE_STATUS[st]}
                        </span>
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
            </section>
          {/each}
        </div>
        {#if elder && waiting.length > 1}
          <button class="btn small" onclick={approveAll}>✓ Approve all {waiting.length}</button>
        {/if}
        {#if plan.kind === 'project'}
          <div class="funding" data-testid="funding">
            <div>
              <span class="muted">Gifts confirmed</span><b data-testid="confirmed">{kwacha(totals.confirmed)}</b>
            </div>
            <div><span class="muted">Waiting</span><b>{kwacha(totals.pending)}</b></div>
            <div><span class="muted">Paid out</span><b>{kwacha(totals.paid)}</b></div>
            <div><span class="muted">Still needed</span><b>{kwacha(stillNeeded)}</b></div>
          </div>
          {#if seesGifts}
            <details class="gifts">
              <summary>Gifts received ({gifts.length})</summary>
              {#if gifts.length}
                <ul>
                  {#each gifts as g (g.id)}
                    <li data-testid="gift" class="g-{g.status}">
                      <span>{short(g.date)} · {g.fund} · {g.kind === 'collection' ? 'Collection' : 'Receipt'}</span>
                      <span><b>{kwacha(g.amount)}</b> · {GIFT_STATUS[g.status]}</span>
                    </li>
                  {/each}
                </ul>
              {:else}<p class="muted">None yet. The Treasury records gifts for this project with each receipt.</p>{/if}
              <p class="muted small">Who gave stays with the Treasury.</p>
            </details>
          {/if}
        {/if}
        {#if budget.length}<h4 class="sub">Older budget lines</h4>
          <p class="muted">
            Approved {kwacha(approvedTotal)}{spentTotal ? ` · spent ${kwacha(spentTotal)}` : ''}{waiting.length
              ? ` · ${waiting.length} waiting for the Elders`
              : ''}
          </p>{/if}
        <ul class="lines">
          {#each budget as l (l.id)}
            <li data-testid="budget-line" class="st-{l.status}">
              <div class="row1">
                <span class="what">{l.item} <b>{kwacha(l.amount)}</b></span>
                <span class="badge">{LINE_STATUS[l.status]}{l.decidedBy ? ` · ${l.decidedBy}` : ''}</span>
              </div>
              <div class="muted">
                {who(l) ? `${lineWords(l.item).doing}: ${who(l)}` : lineWords(l.item).nobody}{l.spent !== null
                  ? ` · spent ${kwacha(l.spent)}`
                  : ''}{totals.requested[l.id]
                  ? ` · asked of the Treasury ${kwacha(totals.requested[l.id]!)}`
                  : ''}{l.requestId
                  ? ` · ${l.requestId}${reqStatus[l.requestId] ? ` (${STATUS_LABEL[reqStatus[l.requestId]!]})` : ''}`
                  : ''}
              </div>
              {#if l.quote}<div class="muted quote" data-testid="quote">Quote: {l.quote}</div>{/if}
              {#if receiptsOf === l.id}
                <Attachments
                  {uid}
                  collectionPath="plans/{plan.id}/budget/{l.id}/files"
                  storagePrefix="plans/{plan.id}/{l.id}"
                  canAdd={canBudget || mine(l)}
                  labels={['Receipt', 'Photo of what was bought', 'Quotation', 'Other']}
                  title="Receipts and photos"
                />
              {/if}
              <div class="tools wrap">
                <button
                  class="btn small"
                  onclick={() => (receiptsOf = receiptsOf === l.id ? '' : l.id)}
                  aria-expanded={receiptsOf === l.id}
                >
                  <Icon name="attach" size={18} /> Receipts
                </button>
                {#if elder && (l.status === 'proposed' || l.status === 'rejected') && quoted(l)}
                  <button class="btn small ok" onclick={() => decide(l, 'approved')}>✓ Approve</button>
                {:else if elder && l.status === 'proposed'}
                  <span class="needs-quote">Needs a price and a quote before approval</span>
                {/if}
                {#if elder && l.status === 'proposed'}
                  <button class="btn small" onclick={() => decide(l, 'rejected')}>Not approved</button>
                {/if}
                {#if l.status === 'approved' && (canBudget || mine(l))}
                  {#if canBudget}
                    <button class="btn small" onclick={() => openAsk(l)}>
                      <Icon name="cash" size={18} /> Ask Treasury
                    </button>
                  {/if}
                  <button class="btn small" onclick={() => (spending = { ...l, text: String(l.amount) })}>
                    <Icon name="receipt" size={18} />
                    {lineWords(l.item).done}
                  </button>
                {/if}
                {#if ownLine(l)}
                  <button
                    onclick={() => (editLine = { ...l, text: l.amount ? String(l.amount) : '' })}
                    aria-label="Edit {l.item}"
                  >
                    <Icon name="edit" size={18} />
                  </button>
                  {#if elder || l.status === 'proposed'}<button
                      class="x"
                      onclick={() => remove(`budget/${l.id}`, l.id)}
                      aria-label="Remove {l.item}"
                    >
                      ✕
                    </button>{/if}
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
</section>

{#if teamOpen}
  <TeamSheet {plan} {uid} {canTeam} onclose={() => (teamOpen = false)} />
{/if}

{#if activeNode}
  <NodeCard
    node={activeNode}
    trail={activeTrail}
    planTitle={plan.title}
    {today}
    eventDate={plan.date || null}
    {elder}
    {canTasks}
    {canBudget}
    {uid}
    planId={plan.id}
    request={activeNode.task.requestId && reqStatus[activeNode.task.requestId]
      ? STATUS_LABEL[reqStatus[activeNode.task.requestId]!]
      : ''}
    asked={totals.requested[activeNode.task.id] ?? 0}
    onask={(t) => {
      activeNodeId = null;
      openAskTask(t);
    }}
    isMine={mine(activeNode.task)}
    canTick={canTick(activeNode.task)}
    {who}
    {short}
    onselect={(id) => (activeNodeId = id)}
    onedit={(t) => {
      activeNodeId = null;
      openTask(t);
    }}
    onaddchild={(parent) => {
      activeNodeId = null;
      openTask(null, parent);
    }}
    onremove={async (t) => {
      if (await removeBranch(t)) {
        activeNodeId = null;
        if (focusId === t.id) focusId = t.parentId ?? null;
      }
    }}
    ontoggle={toggle}
    onconfirm={toggleConfirmed}
    onsaveleaf={saveLeaf}
    onclose={() => (activeNodeId = null)}
  />
{/if}

{#if editProg}
  <Modal title={editProg.id ? 'Programme item' : 'New programme item'} onclose={() => (editProg = null)}>
    <form class="form" onsubmit={saveItem}>
      <label class="stack">Item <input bind:value={editProg.item} maxlength="200" autocomplete="off" required /></label>
      <label class="stack">Time <input type="time" bind:value={editProg.time} /></label>
      <PeoplePicker label="Who leads it" bind:ids={editProg.whoIds} bind:others={editProg.whoOthers} />
      <label class="stack">
        Notes <textarea
          bind:value={editProg.notes}
          maxlength="500"
          rows="3"
          placeholder="Who stood in, what changed, what to remember…"></textarea>
      </label>
      <label class="check">
        <input type="checkbox" bind:checked={editProg.ready} /> Confirmed ready
      </label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editProg = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if editTask}
  <Modal title={editTask.id ? 'Task' : editTask.parentId ? 'New item' : 'New task'} onclose={() => (editTask = null)}>
    <form class="form" onsubmit={saveTask}>
      <label class="stack">
        {editTask.parentId ? 'Item' : 'Task'}
        <input bind:value={editTask.title} maxlength="200" autocomplete="off" required />
      </label>
      <label class="stack">
        Under
        <select bind:value={editTask.parentId}>
          <option value={null}>— the top (a task of its own) —</option>
          {#each placesFor(editTask) as x (x.id)}<option value={x.id}>{x.title}</option>{/each}
        </select>
      </label>
      <PeoplePicker label="Resources (who)" bind:ids={editTask.whoIds} bind:others={editTask.whoOthers} />
      <div class="grid">
        {#if hasChildren(editTask.id)}
          <p class="muted rollup-note">Budget sums automatically from sub-items.</p>
        {:else}
          <label>
            Budget (K) <input bind:value={budgetText} inputmode="decimal" autocomplete="off" placeholder="0.00" />
          </label>
        {/if}
        <label>Time <input type="time" bind:value={editTask.time} /></label>
        <label>By <input type="date" bind:value={editTask.due} /></label>
      </div>
      {#if !editTask.parentId}
        <label class="check">
          <input
            type="checkbox"
            checked={editTask.role === 'programme'}
            onchange={(e) => (editTask!.role = e.currentTarget.checked ? 'programme' : null)}
          />
          Order of Service (Programme branch)
        </label>
      {/if}
      <label class="check">
        <input type="checkbox" bind:checked={editTask.confirmed} /> Confirmed (the resources are arranged)
      </label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editTask = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if editLine}
  <Modal title={editLine.id ? 'Budget line' : 'New budget line'} onclose={() => (editLine = null)}>
    <form class="form" onsubmit={saveLine}>
      <label class="stack">For <input bind:value={editLine.item} maxlength="200" autocomplete="off" required /></label>
      <label class="stack">
        Estimate (K) <input bind:value={editLine.text} inputmode="decimal" autocomplete="off" placeholder="0.00" />
      </label>
      <label class="stack">
        Quote: where the price is from
        <input
          bind:value={editLine.quote}
          maxlength="300"
          autocomplete="off"
          placeholder="e.g. Solwezi Hardware, 16 Dec, K 1,200 (photo under Receipts)"
        />
      </label>
      <p class="muted small">
        The Elders approve a line once it has a price and a quote. Attach the quotation’s photo under Receipts.
      </p>
      <PeoplePicker label={lineWords(editLine.item).who} bind:ids={editLine.whoIds} bind:others={editLine.whoOthers} />
      {#if !elder && editLine.status !== 'proposed'}
        <p class="muted">Changing the estimate sends it back to the Elders for approval.</p>
      {/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editLine = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if spending}
  <Modal title="{lineWords(spending.item).done}: {spending.item}" onclose={() => (spending = null)}>
    <form class="form" onsubmit={saveSpent}>
      <label class="stack">
        What it cost (K) <input bind:value={spending.text} inputmode="decimal" autocomplete="off" />
      </label>
      <p class="muted">Add the receipt and a photo of what was bought:</p>
      <Attachments
        {uid}
        collectionPath="plans/{plan.id}/budget/{spending.id}/files"
        storagePrefix="plans/{plan.id}/{spending.id}"
        canAdd
        labels={['Receipt', 'Photo of what was bought', 'Other']}
        title="Receipts and photos"
      />
      <div class="actions">
        <button type="button" class="btn" onclick={() => (spending = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if asking}
  <Modal title="Ask the Treasury: {asking.item}" onclose={() => (asking = null)}>
    <form class="form" onsubmit={askTreasury}>
      <p>Approved for this {asking.fromTask ? 'item' : 'line'}: <b>{kwacha(asking.amount)}</b></p>
      <p data-testid="already">
        Already requested against this {asking.fromTask ? 'item' : 'line'}: <b>{kwacha(askCheck?.already ?? 0)}</b>
      </p>
      {#if plan.kind === 'project'}
        <p class="muted">Gifts confirmed for the project: {kwacha(totals.confirmed)}</p>
      {/if}
      <label class="stack">
        Amount (K) <input bind:value={asking.text} inputmode="decimal" autocomplete="off" />
      </label>
      {#if askCheck?.amount && askCheck.amount > asking.amount}
        <p class="warn" role="alert">More than the approved line: the Treasury cannot accept it.</p>
      {:else if askCheck?.overLine}
        <p class="warn" role="alert">With what was asked already, this goes past the approved line.</p>
      {/if}
      {#if askCheck?.overFunds}
        <p class="warn" role="alert">The project has not yet received enough confirmed gifts for this.</p>
      {/if}
      <p class="muted">The Treasurer checks it, an Elder approves it, and the Treasurer pays it.</p>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (asking = null)}>Cancel</button>
        <button
          class="btn btn-primary"
          disabled={!askCheck?.amount || askCheck.amount > asking.amount || askCheck.overLine}
        >
          Send to the Treasury
        </button>
      </div>
    </form>
  </Modal>
{/if}

{#if reminding}
  <Modal title="Send reminders" onclose={() => (reminding = false)}>
    {#if guests.length}
      <h3 class="sub">Not on the app</h3>
      <p class="muted">Copy each message and send it on WhatsApp or by SMS.</p>
      <ul class="remind">
        {#each guests as g (g.name)}
          <li data-testid="guest-reminder">
            <span>
              <b>{g.name}</b>
              <span class="muted">
                {[
                  g.tasks.length && `${g.tasks.length} task${g.tasks.length > 1 ? 's' : ''}`,
                  g.parts.length && `${g.parts.length} in the programme`,
                  g.buying.length && `${g.buying.length} to buy`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <button class="btn small" onclick={() => copyGuest(g)}>
              <Icon name="copy" size={18} />
              {copiedGuest === g.name ? 'Copied' : 'Copy'}
            </button>
          </li>
        {/each}
      </ul>
      <h3 class="sub">On the app</h3>
    {/if}
    {#if !reminders.length}
      <p class="muted">Nobody on the roll has an unfinished task, a part in the programme or something to buy yet.</p>
    {:else}
      <p class="muted">
        Each person gets their own list: unfinished tasks, their parts in the programme and approved items to buy.
      </p>
      <button class="btn btn-primary" onclick={remindInApp}>
        <Icon name="bell" size={18} /> Remind all {reminders.length} in the app
      </button>
      {#if remindMsg}<p role="status">{remindMsg}</p>{/if}
      <ul class="remind">
        {#each reminders as r (r.personId)}
          {@const p = people.get(r.personId)}
          {@const link = whatsApp(p?.phone ?? null, reminderText(r, plan, callName(p?.name ?? '') || 'friend'))}
          <li data-testid="reminder">
            <span>
              <b>{p?.name ?? '…'}</b>
              <span class="muted">
                {[
                  r.tasks.length && `${r.tasks.length} task${r.tasks.length > 1 ? 's' : ''}`,
                  r.parts.length && `${r.parts.length} in the programme`,
                  r.buying.length && `${r.buying.length} to buy`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {#if link}<a class="btn small" href={link} target="_blank" rel="noopener">WhatsApp ↗</a>{:else}<span
                class="muted"
              >
                No phone
              </span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  </Modal>
{/if}

{#if sheet}
  <ProgrammeSheet
    title={plan.title}
    date={plan.date}
    startTime={plan.startTime}
    endTime={plan.endTime}
    location={plan.location}
    theme={theme || null}
    items={sheetItems}
    onclose={() => (sheet = false)}
  />
  {#if elder}
    <div class="publish">
      <label>
        Theme line (optional) <input bind:value={theme} maxlength="300" placeholder="e.g. Crossing over with God" />
      </label>
      <button class="btn btn-primary" onclick={publish}><Icon name="publish" size={18} /> Publish to everyone</button>
    </div>
  {/if}
{/if}

{#if editPlan}
  <Modal title="Details" onclose={() => (editPlan = null)}>
    <form class="form" onsubmit={savePlan}>
      <label class="stack">
        {editPlan.kind === 'project' ? 'Project' : 'Event'}
        <input bind:value={editPlan.title} maxlength="120" required />
      </label>
      {#if editPlan.kind === 'project'}
        <label class="stack">
          Fund (where its money comes in)
          <select bind:value={editPlan.fund}>
            <option value={null}>—</option>
            {#each DEFAULT_FUNDS as f (f.name)}<option value={f.name}>{f.name}</option>{/each}
          </select>
        </label>
      {/if}
      <div class="grid">
        {#if editPlan.kind === 'project'}
          <label>Target date (optional) <input type="date" bind:value={editPlan.date} /></label>
        {:else}
          <label>Date <input type="date" bind:value={editPlan.date} required /></label>
        {/if}
        <label>Starts <input type="time" bind:value={editPlan.startTime} /></label>
        <label>Ends <input type="time" bind:value={editPlan.endTime} /></label>
        <label>Where <input bind:value={editPlan.location} maxlength="200" /></label>
        <label>
          Status
          <select bind:value={editPlan.status}>
            <option value="planning">Planning</option>
            <option value="ready">Ready</option>
            <option value="done">Done</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
      </div>
      <label class="stack">
        Team <input bind:value={editPlan.team} maxlength="300" placeholder="Who is planning it" />
      </label>
      <label class="stack">
        About it <textarea bind:value={editPlan.description} rows="3" maxlength="2000"></textarea>
      </label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editPlan = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .plan {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    gap: 0.75rem;
  }
  .bar,
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .grow {
    flex: 1;
  }
  .head h2 {
    margin: 0;
    font-size: var(--text-xl);
  }
  .head p {
    margin: 0.2rem 0;
  }
  .mine {
    color: var(--c-ok);
    font-weight: 700;
  }
  .locked {
    opacity: 0.75;
    justify-self: stretch;
    width: 100%;
    box-sizing: border-box;
  }
  .desc {
    white-space: pre-wrap;
  }
  /* Phones: one part at a time, chosen with the tabs. Wider: all parts, two columns from 1024 px. */
  .tabs {
    display: flex;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .tabs button {
    flex: 1;
    min-height: var(--tap);
    border: 0;
    background: var(--c-surface);
    font-weight: 600;
    color: var(--c-muted);
  }
  .tabs button.on {
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .parts {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  .parts > :global(.card) {
    width: auto;
    max-width: none;
    margin: 0;
  }
  @media (max-width: 719px) {
    .parts[data-tab='programme'] > :not(.part-programme),
    .parts[data-tab='tasks'] > :not(.part-tasks),
    .parts[data-tab='budget'] > :not(.part-budget) {
      display: none;
    }
  }
  @media (min-width: 720px) {
    .tabs {
      display: none;
    }
  }
  @media (min-width: 1024px) {
    .parts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .part-budget {
      grid-column: 1 / -1;
    }
  }
  .funding {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
    gap: 0.5rem;
    margin: 0.5rem 0;
  }
  .funding > div {
    display: grid;
    padding: 0.5rem 0.6rem;
    border-radius: var(--radius);
    background: var(--c-bg);
  }
  .funding span {
    font-size: var(--text-sm);
  }
  .gifts {
    margin: 0 0 0.5rem;
  }
  .gifts summary {
    cursor: pointer;
    font-weight: 600;
    min-height: 44px;
    display: flex;
    align-items: center;
  }
  .gifts ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .gifts li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.25rem 1rem;
    padding: 0.4rem 0;
    border-top: 1px solid var(--c-border);
  }
  .gifts .g-voided {
    text-decoration: line-through;
    opacity: 0.6;
  }
  .small {
    font-size: var(--text-sm);
  }
  .warn {
    color: var(--c-bad);
    font-weight: 600;
  }
  .kind {
    margin: 0;
    color: var(--c-brand);
    font-weight: 700;
    font-size: var(--text-sm);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  h3.sub {
    margin: 0.75rem 0 0.25rem;
    font-size: var(--text);
  }
  .card {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.75rem 1rem;
  }
  h3 {
    margin: 0 0 0.4rem;
    font-size: var(--text-lg);
  }
  .prog,
  .tasks,
  .lines,
  .remind {
    list-style: none;
    margin: 0 0 0.5rem;
    padding: 0;
  }
  .prog li,
  .tasks li,
  .remind li {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    padding: 0.4rem 0;
    border-top: 1px solid var(--c-border);
  }
  .remind li {
    justify-content: space-between;
  }
  /* The run sheet: a 44×44 tap target around the tick, for use on a phone during the night. */
  .tick-hit {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    margin: -0.5rem -0.35rem -0.5rem -0.5rem;
    flex: none;
    cursor: pointer;
  }
  .tick {
    width: 1.5rem;
    height: 1.5rem;
    flex: none;
    accent-color: var(--c-ok);
  }
  .tick-done {
    color: var(--c-ok);
    font-weight: 700;
    width: 1.5rem;
    text-align: center;
  }
  .prog li.done .what b {
    text-decoration: line-through;
    opacity: 0.7;
  }
  .chip {
    margin-left: 0.35rem;
    min-height: 32px;
    padding: 0 0.6rem;
    border-radius: 999px;
    border: 1px dashed var(--c-border);
    background: var(--c-bg);
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .chip.on {
    border-style: solid;
    border-color: var(--c-ok);
    background: var(--c-ok-bg);
    color: var(--c-ok);
    font-weight: 600;
  }
  /* The task tree: items indented under their task, each branch with its own progress. */
  .progress {
    display: grid;
    gap: 0.25rem;
    margin: 0 0 0.5rem;
    font-size: var(--text-sm);
  }
  .bar-out {
    height: 8px;
    border-radius: 999px;
    background: var(--c-bg);
    overflow: hidden;
  }
  .bar-in {
    height: 100%;
    background: var(--c-ok);
    border-radius: 999px;
  }

  .tmeta {
    flex-basis: 100%;
    font-size: var(--text-sm);
  }
  .pct {
    font-size: 0.75rem;
    font-weight: 700;
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }

  .needs-quote {
    font-size: var(--text-sm);
    color: var(--c-muted);
    align-self: center;
  }
  .quote {
    font-size: var(--text-sm);
  }
  .badge.ok {
    background: var(--c-ok-bg);
    color: var(--c-ok);
    margin-left: 0.35rem;
  }
  .note {
    white-space: pre-wrap;
  }
  .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: 44px;
  }
  .lines li {
    display: grid;
    gap: 0.2rem;
    padding: 0.5rem 0;
    border-top: 1px solid var(--c-border);
  }
  .row1 {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: space-between;
    align-items: center;
  }
  .badge {
    font-size: var(--text-sm);
    padding: 0.05rem 0.55rem;
    border-radius: 999px;
    background: var(--c-accent);
  }
  .st-approved .badge,
  .st-bought .badge {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .st-rejected .badge {
    color: var(--c-bad);
  }
  .time {
    min-width: 3.2rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    color: var(--c-brand);
  }
  .what {
    flex: 1;
  }
  /* On a narrow phone the programme's buttons go under the item, so its name keeps the width. */
  .prog li {
    flex-wrap: wrap;
  }
  .prog .what {
    flex: 1 1 11rem;
    min-width: 0;
  }
  .prog .time:empty {
    min-width: 0;
  }
  .tools {
    display: flex;
    gap: 0.2rem;
    margin-left: auto;
    align-items: center;
  }
  .tools.wrap {
    flex-wrap: wrap;
    margin-left: 0;
  }
  .tools button:not(.btn) {
    border: 0;
    background: none;
    min-width: 36px;
    min-height: 36px;
    cursor: pointer;
  }
  .x {
    color: var(--c-bad);
  }
  .ok {
    color: var(--c-ok);
  }
  /* The cards: each task a card, its items listed in it; a card with items opens to them. */
  .cards {
    display: grid;
    gap: 0.75rem;
    margin: 0.5rem 0 0.75rem;
  }
  @media (min-width: 720px) {
    .cards {
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      align-items: start;
    }
  }
  .tcard {
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    padding: 0.7rem 0.8rem;
    display: grid;
    gap: 0.4rem;
    box-shadow: 0 1px 2px color-mix(in srgb, var(--c-text) 6%, transparent);
  }
  .tcard.prog {
    border-left: 4px solid var(--c-brand);
  }
  .tc-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .tc-head h4 {
    margin: 0;
    font-size: var(--text-lg);
  }
  .tc-title {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    min-height: 44px;
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    font-weight: 700;
    font-size: var(--text-lg);
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .tc-title:hover .ttitle {
    color: var(--c-brand);
  }
  .icon {
    min-width: 44px;
    min-height: 44px;
    border: 0;
    background: none;
    color: var(--c-muted);
    cursor: pointer;
  }
  .tc-items {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .tc-items li {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-height: 44px;
    border-top: 1px solid var(--c-border);
  }
  .tcard > .tc-items:first-child li {
    border-top: 0;
  }
  .tc-items input[type='checkbox'] {
    width: 22px;
    height: 22px;
    flex: none;
  }
  .sub-ic {
    width: 22px;
    text-align: center;
    color: var(--c-brand);
    flex: none;
  }
  .tc-row {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 0.05rem;
    padding: 0.35rem 0;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .tc-row .ttitle {
    font-weight: 600;
  }
  .tc-row:hover .ttitle {
    color: var(--c-brand);
  }
  .link-more {
    justify-self: start;
    min-height: 40px;
    border: 0;
    background: none;
    padding: 0;
    color: var(--c-brand);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .tcard .add {
    justify-self: start;
  }
  .crumbs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin: 0.25rem 0 0.5rem;
    font-size: var(--text-sm);
  }
  .crumb {
    border: 0;
    background: none;
    padding: 0.2rem 0;
    color: var(--c-brand);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .focus-head {
    display: grid;
    gap: 0.35rem;
    padding: 0.6rem 0.8rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .focus-head p {
    margin: 0;
  }
  .tc-items li.done .ttitle,
  .tc-items li.done .tmeta {
    text-decoration: line-through;
    color: var(--c-muted);
  }

  .small {
    min-height: 40px;
    padding: 0 0.9rem;
  }
  a.small {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
    color: inherit;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  textarea {
    width: 100%;
    font: inherit;
    padding: 0.5rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .publish {
    position: fixed;
    z-index: 101;
    left: 50%;
    bottom: 1rem;
    transform: translateX(-50%);
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: end;
    padding: 0.6rem 0.8rem;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.15);
    width: min(44rem, calc(100% - 1.5rem));
  }
  .publish label {
    display: grid;
    gap: 0.2rem;
    flex: 1 1 14rem;
    font-size: var(--text-sm);
  }
  .publish input {
    min-height: var(--tap);
    padding: 0 0.6rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 120;
    padding: 0.6rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
  @media print {
    .publish {
      display: none;
    }
  }
  .health-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
    margin-top: 0.5rem;
  }
  .hpill {
    display: inline-flex;
    align-items: center;
    padding: 0.14rem 0.55rem;
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 600;
    background: var(--c-bg);
    color: var(--c-muted);
  }
  .hpill.h-on-track {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .hpill.h-attention {
    background: color-mix(in srgb, var(--c-wait) 15%, var(--c-surface));
    color: var(--c-wait);
  }
  .hpill.h-blocked {
    background: color-mix(in srgb, var(--c-bad) 14%, var(--c-surface));
    color: var(--c-bad);
  }
  .hchip {
    border: 1px solid var(--c-border);
    background: var(--c-surface);
    color: var(--c-brand);
    border-radius: 999px;
    padding: 0.14rem 0.6rem;
    min-height: 32px;
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
  }
  .scope-bar {
    display: inline-flex;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    overflow: hidden;
    margin-bottom: 0.5rem;
  }
  .scope-bar button {
    min-height: 36px;
    padding: 0 0.75rem;
    border: 0;
    background: var(--c-surface);
    color: var(--c-muted);
    font-size: var(--text-sm);
    font-weight: 600;
    cursor: pointer;
  }
  .scope-bar button.on {
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .ttitle-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    border: 0;
    background: none;
    padding: 0;
    text-align: left;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .ttitle-btn:hover .ttitle {
    color: var(--c-brand);
    text-decoration: underline;
  }
  .hdot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 999px;
    flex: none;
  }
  .hdot.h-on-track {
    background: var(--c-ok);
  }
  .hdot.h-attention {
    background: var(--c-wait);
  }
  .hdot.h-blocked {
    background: var(--c-bad);
  }
  .rollup-note {
    margin: 0;
    font-size: var(--text-sm);
    align-self: center;
  }
  .run-top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem;
    margin-bottom: 0.4rem;
  }
  .run-top p {
    margin: 0;
  }
  .pace {
    display: inline-flex;
    align-items: center;
    padding: 0.14rem 0.55rem;
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 700;
  }
  .pace.p-on-time,
  .pace.p-ahead {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .pace.p-behind {
    background: color-mix(in srgb, var(--c-wait) 16%, var(--c-surface));
    color: var(--c-wait);
  }
  .up-next {
    margin: 0 0 0.65rem;
    padding: 0.6rem 0.75rem;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--c-accent) 70%, var(--c-surface));
    border-left: 4px solid var(--c-brand);
    display: grid;
    gap: 0.35rem;
  }
  .un-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .un-kicker {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    padding: 0.08rem 0.45rem;
    border-radius: 999px;
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .un-warn {
    font-size: 0.78rem;
    font-weight: 600;
    padding: 0.08rem 0.5rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--c-wait) 18%, var(--c-surface));
    color: var(--c-wait);
  }
  .un-body {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  .un-acts {
    display: inline-flex;
    gap: 0.35rem;
  }
  .wbs-bud {
    margin: 0 0 0.75rem;
    padding: 0.6rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-bg);
    border: 1px solid var(--c-border);
  }
  .wb-head {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.35rem;
    margin: 0 0 0.35rem;
    padding: 0.2rem 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .wb-group + .wb-group {
    margin-top: 0.7rem;
  }
  .wb-sum {
    margin: 0 0 0.6rem;
  }
  .wbs-bud ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.3rem;
  }
  .wb-row {
    width: 100%;
    min-height: 44px;
    padding: 0.35rem 0.55rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem;
    text-align: left;
    cursor: pointer;
  }
  .wb-right {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-variant-numeric: tabular-nums;
  }
</style>
