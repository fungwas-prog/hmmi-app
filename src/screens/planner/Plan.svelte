<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  /** One plan: details, programme (order of service), tasks, budget, and reminders to those taking part. */
  import { onDestroy } from 'svelte';
  import { collection, doc, onSnapshot, type QueryDocumentSnapshot, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import PeoplePicker from '../../lib/PeoplePicker.svelte';
  import ProgrammeSheet from '../../lib/ProgrammeSheet.svelte';
  import TeamSheet from './TeamSheet.svelte';
  import Attachments from '../../lib/Attachments.svelte';
  import { churchDate } from '../../../shared/attendance';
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
    guestReminders,
    type PlanTask,
    type ProgrammeItem,
  } from '../../../shared/planner';
  import { isElder, type Role } from '../../../shared/roles';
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
  const canTeam = $derived(my.has('team'));
  // Follows the plan: someone added to the team (or a part opened to all) sees it at once.
  const see = $derived({
    programme: seesPart(plan, 'programme', personId, elder),
    tasks: seesPart(plan, 'tasks', personId, elder),
    budget: seesPart(plan, 'budget', personId, elder),
  });
  // Phones show one part at a time.
  let tab = $state<'programme' | 'tasks' | 'budget'>('programme');
  const mine = (w: { whoIds: string[] }) => w.whoIds.includes(personId);
  let teamOpen = $state(false);
  let receiptsOf = $state('');
  let programme = $state<ProgrammeItem[]>([]);
  let tasks = $state<PlanTask[]>([]);
  let budget = $state<BudgetLine[]>([]);
  let people = $state<Map<string, { name: string; phone: string | null }>>(new Map());
  let reqStatus = $state<Record<string, RequestStatus>>({});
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
  const todo = $derived(
    [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? '9').localeCompare(b.due ?? '9')),
  );
  const late = $derived(new Set(overdue(tasks, today).map((t) => t.id)));
  const done = $derived(tasks.filter((t) => t.done).length);
  const approvedTotal = $derived(budgetTotal(budget.filter((l) => l.status === 'approved' || l.status === 'bought')));
  const spentTotal = $derived(budget.reduce((t, l) => t + (l.spent ?? 0), 0));
  const waiting = $derived(budget.filter((l) => l.status === 'proposed' && l.amount > 0));
  const reminders = $derived(remindersFor(tasks, programme, budget));
  const guests = $derived(guestReminders(tasks, programme, budget));
  let copiedGuest = $state('');
  async function copyGuest(g: (typeof guests)[number]) {
    await navigator.clipboard?.writeText(reminderText(g, plan, g.name.split(' ')[0] || 'friend')).catch(() => {});
    copiedGuest = g.name;
  }
  const long = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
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
      }));
    });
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
      }));
    });
  });
  // Where each line's request to the Treasury has got to, kept up to date (for those who may see it).
  const requestIds = $derived([...new Set(budget.map((b) => b.requestId).filter((x): x is string => !!x))].join(','));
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
  function newItem() {
    const last = sorted.at(-1);
    editProg = { id: '', order: (last?.order ?? 0) + 10, time: '', item: '', whoIds: [], whoOthers: [], notes: '' };
  }
  async function saveItem(e: SubmitEvent) {
    e.preventDefault();
    const p = editProg!;
    if (!p.item.trim()) return;
    await put(
      `programme/${p.id || crypto.randomUUID().slice(0, 12)}`,
      {
        order: p.order,
        time: p.time || null,
        item: p.item.trim().slice(0, 200),
        notes: p.notes?.trim() || null,
        ...whoData(p),
      },
      `Programme: ${p.item}`,
    );
    editProg = null;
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
        await put(
          `programme/${x.id}`,
          { order: order.get(x.id), time: x.time, item: x.item, notes: x.notes, ...whoData(x) },
          `Move ${x.item}`,
        );
  }

  // ---- Tasks ----
  const taskData = (t: PlanTask, done = t.done) => ({
    title: t.title.trim().slice(0, 200),
    due: t.due || null,
    done,
    doneBy: done ? name.slice(0, 120) || null : null,
    doneAt: done ? today : null,
    ...whoData(t),
  });
  async function toggle(t: PlanTask) {
    // Keep the names as stored, so only the tick changes.
    await put(`tasks/${t.id}`, { ...taskData(t, !t.done), who: stored.get(t.id) ?? null }, `Task: ${t.title}`);
  }
  async function saveTask(e: SubmitEvent) {
    e.preventDefault();
    const t = editTask!;
    if (!t.title.trim()) return;
    await put(`tasks/${t.id || crypto.randomUUID().slice(0, 12)}`, taskData(t), `Task: ${t.title}`);
    editTask = null;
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
      ...whoData(x),
    };
  };
  async function saveLine(e: SubmitEvent) {
    e.preventDefault();
    const l = editLine!;
    const amount = l.text.trim() ? parseAmount(l.text) : 0;
    if (!l.item.trim() || amount === null) return;
    // A new estimate goes back to the Elders for approval.
    const back = !elder && l.id && amount !== budget.find((b) => b.id === l.id)?.amount && l.status !== 'proposed';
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
  async function askTreasury(l: BudgetLine) {
    if (sure !== `req-${l.id}`) {
      sure = `req-${l.id}`;
      return say(`Tap again to ask the Treasury for ${kwacha(l.amount)}`);
    }
    sure = '';
    const id = requestNumber(today);
    const sync = await syncFor(uid);
    await sync.submit({
      path: `expenseRequests/${id}`,
      data: {
        purpose: `${plan.title}: ${l.item}`.slice(0, 200),
        amount: l.amount,
        neededBy: plan.date >= today ? plan.date : null,
        department: 'Planner',
        fund: null,
        requesterName: name.slice(0, 120),
        date: today,
        status: 'submitted',
      },
      byFields: ['requestedBy'],
      stamp: ['createdAt'],
      label: `Expense request ${id}`,
    });
    notifyOthers('expense', id);
    await put(`budget/${l.id}`, lineData(l, { requestId: id }), `Budget: ${l.item}`);
    reqStatus = { ...reqStatus, [id]: 'submitted' };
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
    if (!p.title.trim() || !p.date) return;
    const sync = await syncFor(uid);
    await sync.submit({
      path: `plans/${plan.id}`,
      data: {
        title: p.title.trim().slice(0, 120),
        date: p.date,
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
    editPlan = null;
  }
  const sheetItems = $derived(sorted.map((p) => ({ time: p.time, item: p.item, who: who(p) || null })));
  async function publish() {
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
        ? ` · ${done} of ${tasks.length} tasks done${late.size ? ` · ${late.size} late` : ''}`
        : ''}{see.budget ? ` · approved ${kwacha(approvedTotal)}` : ''}
    </p>
    {#if plan.members[personId]}<p class="mine">You are on the team: {plan.members[personId]!.role}</p>{/if}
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
    {#each [['programme', 'Programme'], ['tasks', 'Tasks'], ['budget', 'Budget']] as [k, label] (k)}
      <button role="tab" aria-selected={tab === k} class:on={tab === k} onclick={() => (tab = k as typeof tab)}>
        {label}
      </button>
    {/each}
  </div>

  <div class="parts" data-tab={tab}>
    {#if !see.programme}{@render locked('Programme')}{:else}
      <section class="card part-programme" aria-labelledby="prog-title">
        <h3 id="prog-title">Programme</h3>
        {#if !sorted.length}<p class="muted">No items yet.</p>{/if}
        <ol class="prog">
          {#each sorted as p, i (p.id)}
            <li data-testid="programme-item">
              <span class="time">{p.time ?? ''}</span>
              <span class="what">
                <b>{p.item}</b>{#if who(p)}<span class="muted">{` · ${who(p)}`}</span>{/if}{#if p.notes}<br /><span
                    class="muted"
                  >
                    {p.notes}
                  </span>{/if}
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
        {#if canProg}<button class="btn small" onclick={newItem}>+ Programme item</button>{/if}
      </section>
    {/if}

    {#if !see.tasks}{@render locked('Tasks')}{:else}
      <section class="card part-tasks" aria-labelledby="task-title">
        <h3 id="task-title">Tasks ({done}/{tasks.length})</h3>
        <ul class="tasks">
          {#each todo as t (t.id)}
            <li class:late={late.has(t.id)} class:done={t.done} data-testid="task">
              <label>
                <input type="checkbox" checked={t.done} onchange={() => toggle(t)} disabled={!canTasks && !mine(t)} />
                <span>
                  {t.title}
                  <span class="muted">
                    {[who(t), t.due ? `by ${short(t.due)}` : null].filter(Boolean).join(' · ')}{late.has(t.id)
                      ? ' · late'
                      : ''}
                  </span>
                </span>
              </label>
              {#if canTasks}<span class="tools">
                  <button onclick={() => (editTask = { ...t })} aria-label="Edit {t.title}">
                    <Icon name="edit" size={18} />
                  </button>
                  <button class="x" onclick={() => remove(`tasks/${t.id}`, t.id)} aria-label="Remove {t.title}">
                    ✕
                  </button>
                </span>{/if}
            </li>
          {/each}
        </ul>
        {#if canTasks}<button
            class="btn small"
            onclick={() => (editTask = { id: '', title: '', whoIds: [], whoOthers: [], due: '', done: false })}
          >
            + Task
          </button>{/if}
      </section>
    {/if}

    {#if !see.budget}{@render locked('Budget')}{:else}
      <section class="card part-budget" aria-labelledby="bud-title">
        <h3 id="bud-title">Budget · {kwacha(budgetTotal(budget))}</h3>
        <p class="muted">
          Approved {kwacha(approvedTotal)}{spentTotal ? ` · spent ${kwacha(spentTotal)}` : ''}{waiting.length
            ? ` · ${waiting.length} waiting for the Elders`
            : ''}
        </p>
        {#if elder && waiting.length > 1}
          <button class="btn small" onclick={approveAll}>✓ Approve all {waiting.length}</button>
        {/if}
        <ul class="lines">
          {#each budget as l (l.id)}
            <li data-testid="budget-line" class="st-{l.status}">
              <div class="row1">
                <span class="what">{l.item} <b>{kwacha(l.amount)}</b></span>
                <span class="badge">{LINE_STATUS[l.status]}{l.decidedBy ? ` · ${l.decidedBy}` : ''}</span>
              </div>
              <div class="muted">
                {who(l) ? `Buying: ${who(l)}` : 'Nobody given to buy it yet'}{l.spent !== null
                  ? ` · spent ${kwacha(l.spent)}`
                  : ''}{l.requestId
                  ? ` · ${l.requestId}${reqStatus[l.requestId] ? ` (${STATUS_LABEL[reqStatus[l.requestId]!]})` : ''}`
                  : ''}
              </div>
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
                {#if elder && (l.status === 'proposed' || l.status === 'rejected') && l.amount > 0}
                  <button class="btn small ok" onclick={() => decide(l, 'approved')}>✓ Approve</button>
                {/if}
                {#if elder && l.status === 'proposed'}
                  <button class="btn small" onclick={() => decide(l, 'rejected')}>Not approved</button>
                {/if}
                {#if l.status === 'approved' && (canBudget || mine(l))}
                  {#if !l.requestId && canBudget}
                    <button class="btn small" onclick={() => askTreasury(l)}>
                      {#if sure === `req-${l.id}`}Tap again{:else}<Icon name="cash" size={18} /> Ask Treasury{/if}
                    </button>
                  {/if}
                  <button class="btn small" onclick={() => (spending = { ...l, text: String(l.amount) })}>
                    <Icon name="receipt" size={18} /> Bought
                  </button>
                {/if}
                {#if canBudget}
                  <button
                    onclick={() => (editLine = { ...l, text: l.amount ? String(l.amount) : '' })}
                    aria-label="Edit {l.item}"
                  >
                    <Icon name="edit" size={18} />
                  </button>
                  <button class="x" onclick={() => remove(`budget/${l.id}`, l.id)} aria-label="Remove {l.item}">
                    ✕
                  </button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
        {#if canBudget}<button
            class="btn small"
            onclick={() =>
              (editLine = {
                id: '',
                item: '',
                amount: 0,
                status: 'proposed',
                decidedBy: null,
                spent: null,
                requestId: null,
                whoIds: [],
                whoOthers: [],
                text: '',
              })}
          >
            + Budget line
          </button>{/if}
      </section>
    {/if}
  </div>
</section>

{#if teamOpen}
  <TeamSheet {plan} {uid} {canTeam} onclose={() => (teamOpen = false)} />
{/if}

{#if editProg}
  <Modal title={editProg.id ? 'Programme item' : 'New programme item'} onclose={() => (editProg = null)}>
    <form class="form" onsubmit={saveItem}>
      <label class="stack">Item <input bind:value={editProg.item} maxlength="200" autocomplete="off" required /></label>
      <label class="stack">Time <input type="time" bind:value={editProg.time} /></label>
      <PeoplePicker label="Who leads it" bind:ids={editProg.whoIds} bind:others={editProg.whoOthers} />
      <label class="stack">Notes <input bind:value={editProg.notes} maxlength="500" autocomplete="off" /></label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editProg = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if editTask}
  <Modal title={editTask.id ? 'Task' : 'New task'} onclose={() => (editTask = null)}>
    <form class="form" onsubmit={saveTask}>
      <label class="stack">
        Task <input bind:value={editTask.title} maxlength="200" autocomplete="off" required />
      </label>
      <PeoplePicker label="Who does it" bind:ids={editTask.whoIds} bind:others={editTask.whoOthers} />
      <label class="stack">By <input type="date" bind:value={editTask.due} /></label>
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
      <PeoplePicker label="Who buys it" bind:ids={editLine.whoIds} bind:others={editLine.whoOthers} />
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
  <Modal title="Bought: {spending.item}" onclose={() => (spending = null)}>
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
          {@const link = whatsApp(p?.phone ?? null, reminderText(r, plan, (p?.name ?? '').split(' ')[0] || 'friend'))}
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
        <label>Date <input type="date" bind:value={editPlan.date} required /></label>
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
  .tasks label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex: 1;
  }
  .tasks input[type='checkbox'] {
    width: 22px;
    height: 22px;
  }
  .tasks li.done span {
    text-decoration: line-through;
    color: var(--c-muted);
  }
  .tasks li.late {
    color: var(--c-bad);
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
</style>
