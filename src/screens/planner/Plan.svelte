<script lang="ts">
  /** One plan: details, programme (order of service), tasks and budget. */
  import { onDestroy } from 'svelte';
  import { collection, deleteDoc, doc, getDoc, onSnapshot, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { kwacha, parseAmount } from '../../../shared/finance';
  import { requestNumber, STATUS_LABEL, type RequestStatus } from '../../../shared/expenses';
  import {
    budgetTotal,
    countdown,
    overdue,
    type BudgetLine,
    type PlanDoc,
    type PlanTask,
    type ProgrammeItem,
  } from '../../../shared/planner';
  import { isElder, type Role } from '../../../shared/roles';
  import { notifyOthers } from '../../lib/push';

  let {
    plan,
    uid,
    roles,
    name,
    onback,
  }: { plan: PlanDoc; uid: string; roles: Role[]; name: string; onback: () => void } = $props();

  const today = churchDate(Date.now());
  const elder = $derived(isElder(roles));
  let programme = $state<ProgrammeItem[]>([]);
  let tasks = $state<PlanTask[]>([]);
  let budget = $state<BudgetLine[]>([]);
  let reqStatus = $state<Record<string, RequestStatus>>({});
  let editProg = $state<ProgrammeItem | null>(null);
  let editTask = $state<PlanTask | null>(null);
  let editLine = $state<(BudgetLine & { text: string }) | null>(null);
  let editPlan = $state<PlanDoc | null>(null);
  let toast = $state('');
  let sure = $state('');
  const stops: Unsubscribe[] = [];

  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const sorted = $derived([...programme].sort((a, b) => a.order - b.order));
  const todo = $derived(
    [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? '9').localeCompare(b.due ?? '9')),
  );
  const late = $derived(new Set(overdue(tasks, today).map((t) => t.id)));
  const done = $derived(tasks.filter((t) => t.done).length);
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

  void getDb().then((db) => {
    const base = `plans/${plan.id}`;
    stops.push(
      onSnapshot(collection(db, `${base}/programme`), (snap) => {
        programme = snap.docs.map((d) => ({
          id: d.id,
          order: Number(d.get('order') ?? 0),
          time: s(d.get('time')),
          item: String(d.get('item') ?? ''),
          who: s(d.get('who')),
          notes: s(d.get('notes')),
        }));
      }),
      onSnapshot(collection(db, `${base}/tasks`), (snap) => {
        tasks = snap.docs.map((d) => ({
          id: d.id,
          title: String(d.get('title') ?? ''),
          who: s(d.get('who')),
          due: s(d.get('due')),
          done: d.get('done') === true,
        }));
      }),
      onSnapshot(collection(db, `${base}/budget`), (snap) => {
        budget = snap.docs.map((d) => ({
          id: d.id,
          item: String(d.get('item') ?? ''),
          amount: Number(d.get('amount') ?? 0),
          requestId: s(d.get('requestId')),
        }));
        for (const b of budget)
          if (b.requestId && !reqStatus[b.requestId])
            void getDoc(doc(db, 'expenseRequests', b.requestId))
              .then((r) => {
                if (r.exists()) reqStatus = { ...reqStatus, [b.requestId!]: r.get('status') as RequestStatus };
              })
              .catch(() => {});
      }),
    );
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
    await deleteDoc(doc(await getDb(), `plans/${plan.id}/${path}`));
  }

  // ---- Programme ----
  function newItem() {
    const last = sorted.at(-1);
    editProg = { id: '', order: (last?.order ?? 0) + 10, time: '', item: '', who: '', notes: '' };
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
        who: p.who?.trim() || null,
        notes: p.notes?.trim() || null,
      },
      `Programme: ${p.item}`,
    );
    editProg = null;
  }
  async function move(p: ProgrammeItem, dir: -1 | 1) {
    const i = sorted.indexOf(p);
    const other = sorted[i + dir];
    if (!other) return;
    const { id: a, ...pa } = p;
    const { id: b, ...pb } = other;
    await put(`programme/${a}`, { ...pa, order: other.order }, `Move ${p.item}`);
    await put(`programme/${b}`, { ...pb, order: p.order }, `Move ${other.item}`);
  }

  // ---- Tasks ----
  async function toggle(t: PlanTask) {
    const { id, ...rest } = t;
    await put(
      `tasks/${id}`,
      { ...rest, done: !t.done, doneBy: !t.done ? name.slice(0, 120) : null, doneAt: !t.done ? today : null },
      `Task: ${t.title}`,
    );
  }
  async function saveTask(e: SubmitEvent) {
    e.preventDefault();
    const t = editTask!;
    if (!t.title.trim()) return;
    await put(
      `tasks/${t.id || crypto.randomUUID().slice(0, 12)}`,
      { title: t.title.trim().slice(0, 200), who: t.who?.trim() || null, due: t.due || null, done: t.done },
      `Task: ${t.title}`,
    );
    editTask = null;
  }

  // ---- Budget ----
  async function saveLine(e: SubmitEvent) {
    e.preventDefault();
    const l = editLine!;
    const amount = l.text.trim() ? parseAmount(l.text) : 0;
    if (!l.item.trim() || amount === null) return;
    await put(
      `budget/${l.id || crypto.randomUUID().slice(0, 12)}`,
      { item: l.item.trim().slice(0, 200), amount, requestId: l.requestId },
      `Budget: ${l.item}`,
    );
    editLine = null;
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
    await put(`budget/${l.id}`, { item: l.item, amount: l.amount, requestId: id }, `Budget: ${l.item}`);
    reqStatus = { ...reqStatus, [id]: 'submitted' };
    say(`Sent to the Treasury as ${id}`);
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
      },
      merge: true,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Plan: ${p.title}`,
    });
    editPlan = null;
  }
  async function toCalendar() {
    const sync = await syncFor(uid);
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
      },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Calendar: ${plan.title}`,
    });
    say('On Home’s calendar for everyone');
  }
</script>

<section class="plan" aria-labelledby="plan-title">
  <div class="no-print bar">
    <button class="btn" onclick={onback}>‹ All plans</button>
    <span class="grow"></span>
    <button class="btn" onclick={() => window.print()}>🖨 Print programme</button>
  </div>

  <header class="head">
    <h2 id="plan-title">{plan.title}</h2>
    <p>
      {long(plan.date)}{plan.startTime
        ? ` · ${plan.startTime}${plan.endTime ? `–${plan.endTime}` : ''}`
        : ''}{plan.location ? ` · ${plan.location}` : ''}
    </p>
    <p class="no-print muted">
      <b>{countdown(plan.date, today)}</b> · {done} of {tasks.length} tasks done{late.size
        ? ` · ${late.size} late`
        : ''} · budget {kwacha(budgetTotal(budget))}
    </p>
    {#if plan.team}<p class="muted">Team: {plan.team}</p>{/if}
    {#if plan.description}<p class="desc">{plan.description}</p>{/if}
    <div class="no-print acts">
      <button class="btn small" onclick={() => (editPlan = { ...plan })}>✏️ Details</button>
      {#if elder}<button class="btn small" onclick={toCalendar}>📅 Put on Home’s calendar</button>{/if}
    </div>
  </header>

  <section class="card" aria-labelledby="prog-title">
    <h3 id="prog-title">Programme</h3>
    {#if !sorted.length}<p class="muted">No items yet.</p>{/if}
    <ol class="prog">
      {#each sorted as p, i (p.id)}
        <li data-testid="programme-item">
          <span class="time">{p.time ?? ''}</span>
          <span class="what">
            <b>{p.item}</b>{#if p.who}<span class="muted">{` · ${p.who}`}</span>{/if}{#if p.notes}<br /><span
                class="muted"
              >
                {p.notes}
              </span>{/if}
          </span>
          <span class="no-print tools">
            <button onclick={() => move(p, -1)} disabled={i === 0} aria-label="Move {p.item} up">▲</button>
            <button onclick={() => move(p, 1)} disabled={i === sorted.length - 1} aria-label="Move {p.item} down">
              ▼
            </button>
            <button onclick={() => (editProg = { ...p })} aria-label="Edit {p.item}">✏️</button>
            <button class="x" onclick={() => remove(`programme/${p.id}`, p.id)} aria-label="Remove {p.item}">✕</button>
          </span>
        </li>
      {/each}
    </ol>
    <button class="btn small no-print" onclick={newItem}>+ Programme item</button>
  </section>

  <section class="card no-print" aria-labelledby="task-title">
    <h3 id="task-title">Tasks ({done}/{tasks.length})</h3>
    <ul class="tasks">
      {#each todo as t (t.id)}
        <li class:late={late.has(t.id)} class:done={t.done} data-testid="task">
          <label>
            <input type="checkbox" checked={t.done} onchange={() => toggle(t)} />
            <span>
              {t.title}
              <span class="muted">
                {[t.who, t.due ? `by ${short(t.due)}` : null].filter(Boolean).join(' · ')}{late.has(t.id)
                  ? ' · late'
                  : ''}
              </span>
            </span>
          </label>
          <span class="tools">
            <button onclick={() => (editTask = { ...t })} aria-label="Edit {t.title}">✏️</button>
            <button class="x" onclick={() => remove(`tasks/${t.id}`, t.id)} aria-label="Remove {t.title}">✕</button>
          </span>
        </li>
      {/each}
    </ul>
    <button class="btn small" onclick={() => (editTask = { id: '', title: '', who: '', due: '', done: false })}>
      + Task
    </button>
  </section>

  <section class="card no-print" aria-labelledby="bud-title">
    <h3 id="bud-title">Budget · {kwacha(budgetTotal(budget))}</h3>
    <ul class="tasks">
      {#each budget as l (l.id)}
        <li data-testid="budget-line">
          <span class="what">
            {l.item} <b>{kwacha(l.amount)}</b>
            {#if l.requestId}<span class="muted">
                · {l.requestId}{reqStatus[l.requestId] ? ` · ${STATUS_LABEL[reqStatus[l.requestId]!]}` : ''}
              </span>{/if}
          </span>
          <span class="tools">
            {#if !l.requestId && l.amount > 0}
              <button class="btn small" onclick={() => askTreasury(l)}>
                {sure === `req-${l.id}` ? 'Tap again' : '💵 Ask Treasury'}
              </button>
            {/if}
            <button
              onclick={() => (editLine = { ...l, text: l.amount ? String(l.amount) : '' })}
              aria-label="Edit {l.item}"
            >
              ✏️
            </button>
            <button class="x" onclick={() => remove(`budget/${l.id}`, l.id)} aria-label="Remove {l.item}">✕</button>
          </span>
        </li>
      {/each}
    </ul>
    <button class="btn small" onclick={() => (editLine = { id: '', item: '', amount: 0, requestId: null, text: '' })}>
      + Budget line
    </button>
  </section>
</section>

{#if editProg}
  <Modal title={editProg.id ? 'Programme item' : 'New programme item'} onclose={() => (editProg = null)}>
    <form class="form" onsubmit={saveItem}>
      <div class="grid">
        <label>Time <input type="time" bind:value={editProg.time} /></label>
        <label>Who <input bind:value={editProg.who} maxlength="200" autocomplete="off" /></label>
      </div>
      <label class="stack">Item <input bind:value={editProg.item} maxlength="200" autocomplete="off" required /></label>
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
      <div class="grid">
        <label>Who <input bind:value={editTask.who} maxlength="200" autocomplete="off" /></label>
        <label>By <input type="date" bind:value={editTask.due} /></label>
      </div>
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
        Amount (K) <input bind:value={editLine.text} inputmode="decimal" autocomplete="off" placeholder="0.00" />
      </label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editLine = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if editPlan}
  <Modal title="Details" onclose={() => (editPlan = null)}>
    <form class="form" onsubmit={savePlan}>
      <label class="stack">Event <input bind:value={editPlan.title} maxlength="120" required /></label>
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
    max-width: 50rem;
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
  .desc {
    white-space: pre-wrap;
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
  .tasks {
    list-style: none;
    margin: 0 0 0.5rem;
    padding: 0;
  }
  .prog li,
  .tasks li {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    padding: 0.4rem 0;
    border-top: 1px solid var(--c-border);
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
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 40;
    padding: 0.6rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
  @media print {
    .no-print {
      display: none !important;
    }
    .card {
      border: 0;
    }
  }
</style>
