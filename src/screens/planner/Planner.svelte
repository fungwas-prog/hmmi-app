<script lang="ts">
  /** The Planner: church events and their plans. Elders start a plan (from a template); leaders work on it. */
  import { onDestroy } from 'svelte';
  import { collection, onSnapshot, query, where, type Query, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { TEMPLATES, countdown, datedTasks, type PlanDoc, type TeamMember } from '../../../shared/planner';
  import { isElder, type Role } from '../../../shared/roles';
  import Plan from './Plan.svelte';
  import PeoplePicker from '../../lib/PeoplePicker.svelte';

  let { uid, roles, name, personId }: { uid: string; roles: Role[]; name: string; personId: string } = $props();

  const today = churchDate(Date.now());
  const elder = $derived(isElder(roles));
  let byQuery = $state<Record<string, PlanDoc[]>>({});
  const plans = $derived([
    ...new Map(
      Object.values(byQuery)
        .flat()
        .map((p) => [p.id, p]),
    ).values(),
  ]);
  let leadIds = $state<string[]>([]);
  let leadOthers = $state<string[]>([]);
  let ready = $state(false);
  let open = $state<string | null>(sessionStorage.getItem('hmmi:plan'));
  let starting = $state(false);
  let showPast = $state(false);
  let f = $state({ template: 0, title: '', date: '', startTime: '', endTime: '', location: '' });
  let error = $state('');
  const stops: Unsubscribe[] = [];

  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const upcoming = $derived(plans.filter((p) => p.date >= today).sort((a, b) => a.date.localeCompare(b.date)));
  const past = $derived(plans.filter((p) => p.date < today).sort((a, b) => b.date.localeCompare(a.date)));
  const current = $derived(plans.find((p) => p.id === open) ?? null);
  const long = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });

  function toPlan(id: string, d: Record<string, unknown>): PlanDoc {
    const show = (d.show ?? {}) as Record<string, string>;
    const vis = (v: string | undefined, dflt: 'everyone' | 'team') => (v === 'everyone' || v === 'team' ? v : dflt);
    return {
      id,
      title: String(d.title ?? ''),
      date: String(d.date ?? ''),
      startTime: s(d.startTime),
      endTime: s(d.endTime),
      location: s(d.location),
      description: s(d.description),
      team: s(d.team),
      status: String(d.status ?? 'planning'),
      open: d.open === true,
      show: {
        programme: vis(show.programme, 'everyone'),
        tasks: vis(show.tasks, 'team'),
        budget: vis(show.budget, 'team'),
      },
      members: (d.members as Record<string, TeamMember> | undefined) ?? {},
    };
  }

  // Elders see every plan; everyone else the plans of their teams and those open to the church.
  void getDb().then((db) => {
    const col = collection(db, 'plans');
    const qs: Record<string, Query> = elder
      ? { all: col }
      : {
          mine: query(col, where('memberIds', 'array-contains', personId)),
          open: query(col, where('open', '==', true)),
        };
    for (const [k, q] of Object.entries(qs))
      stops.push(
        onSnapshot(
          q,
          (snap) => {
            byQuery = { ...byQuery, [k]: snap.docs.map((d) => toPlan(d.id, d.data())) };
            ready = true;
          },
          () => (ready = true),
        ),
      );
  });
  onDestroy(() => stops.forEach((x) => x()));

  function show(id: string | null) {
    open = id;
    if (id) sessionStorage.setItem('hmmi:plan', id);
    else sessionStorage.removeItem('hmmi:plan');
  }

  function pick(i: number) {
    const t = TEMPLATES[i]!;
    const y = Number(today.slice(0, 4));
    f = {
      template: i,
      title: t.title,
      // A crossover is on 31 December.
      date: t.name === 'Crossover night' ? `${today.slice(5) > '12-31' ? y + 1 : y}-12-31` : '',
      startTime: t.startTime,
      endTime: t.endTime,
      location: '',
    };
  }

  let roll = $state<Map<string, string>>(new Map());
  void getDb().then((db) =>
    stops.push(
      onSnapshot(
        collection(db, 'people'),
        (snap) => (roll = new Map(snap.docs.map((d) => [d.id, String(d.get('name') ?? '')]))),
        () => {},
      ),
    ),
  );
  const leadName = (pid: string) => (roll.get(pid) ?? '').slice(0, 120);

  async function start(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (!f.title.trim()) return void (error = 'Give the event a name');
    if (!f.date) return void (error = 'Choose the date');
    const t = TEMPLATES[f.template]!;
    const id = crypto.randomUUID().slice(0, 12);
    const sync = await syncFor(uid);
    await sync.submit({
      path: `plans/${id}`,
      data: {
        title: f.title.trim().slice(0, 120),
        date: f.date,
        startTime: f.startTime || null,
        endTime: f.endTime || null,
        location: f.location.trim() || null,
        description: null,
        team: null,
        status: 'planning',
        // Kept to the team until the lead opens it to the church.
        open: false,
        show: { programme: 'everyone', tasks: 'team', budget: 'team' },
        members: Object.fromEntries(
          leadIds.map((pid) => [pid, { name: leadName(pid), role: 'Project lead', rights: ['lead'] }]),
        ),
        memberIds: leadIds,
      },
      byFields: ['createdBy', 'updatedBy'],
      stamp: ['createdAt', 'updatedAt'],
      label: `Plan: ${f.title.trim()}`,
    });
    for (const [i, p] of t.programme.entries())
      await sync.submit({
        path: `plans/${id}/programme/${crypto.randomUUID().slice(0, 12)}`,
        data: { ...p, order: i * 10 },
        label: `Programme: ${p.item}`,
      });
    for (const x of datedTasks(t, f.date, today))
      await sync.submit({
        path: `plans/${id}/tasks/${crypto.randomUUID().slice(0, 12)}`,
        data: { title: x.title, whoIds: [], whoOthers: [], who: null, due: x.due, done: false },
        label: `Task: ${x.title}`,
      });
    for (const b of t.budget)
      await sync.submit({
        path: `plans/${id}/budget/${crypto.randomUUID().slice(0, 12)}`,
        data: { item: b.item, amount: 0, status: 'proposed', whoIds: [], whoOthers: [], requestId: null },
        label: `Budget: ${b.item}`,
      });
    starting = false;
    show(id);
  }
</script>

{#if current}
  <Plan plan={current} {uid} {roles} {name} {personId} onback={() => show(null)} />
{:else}
  <section class="planner" aria-labelledby="pl-title">
    <div class="bar">
      <h2 id="pl-title">Planner</h2>
      {#if elder}
        <button
          class="btn btn-primary"
          onclick={() => {
            pick(0);
            starting = true;
          }}
        >
          + New plan
        </button>
      {/if}
    </div>
    {#if !ready}
      <p class="muted" aria-busy="true">Opening…</p>
    {:else if !upcoming.length}
      <p class="muted">
        No events being planned. {elder ? 'Tap “+ New plan” to start one, for example the crossover night.' : ''}
      </p>
    {/if}
    {#each upcoming as p (p.id)}
      <button class="plan" onclick={() => show(p.id)} data-testid="plan">
        <b>{p.title}</b>
        <span class="muted">{long(p.date)}{p.startTime ? ` · ${p.startTime}` : ''} · {countdown(p.date, today)}</span>
        <span class="status s-{p.status}">
          {p.status === 'ready' ? 'Ready' : p.status === 'cancelled' ? 'Cancelled' : 'Planning'}
        </span>
      </button>
    {/each}
    {#if past.length}
      <button class="link" onclick={() => (showPast = !showPast)}>
        {showPast ? 'Hide' : 'Show'} past events ({past.length})
      </button>
      {#if showPast}
        {#each past as p (p.id)}
          <button class="plan past" onclick={() => show(p.id)}>
            <b>{p.title}</b><span class="muted">{long(p.date)}</span>
          </button>
        {/each}
      {/if}
    {/if}
  </section>
{/if}

{#if starting}
  <Modal title="New plan" onclose={() => (starting = false)}>
    <form class="form" onsubmit={start}>
      <label class="stack">
        Start from
        <select value={f.template} onchange={(e) => pick(Number(e.currentTarget.value))}>
          {#each TEMPLATES as t, i (t.name)}<option value={i}>{t.name}</option>{/each}
        </select>
      </label>
      <label class="stack">Event <input bind:value={f.title} maxlength="120" autocomplete="off" /></label>
      <div class="grid">
        <label>Date <input type="date" bind:value={f.date} min={today} /></label>
        <label>Starts <input type="time" bind:value={f.startTime} /></label>
        <label>Ends <input type="time" bind:value={f.endTime} /></label>
        <label>
          Where <input bind:value={f.location} maxlength="200" autocomplete="off" placeholder="Main church" />
        </label>
      </div>
      <PeoplePicker label="Project lead (can add the rest of the team)" bind:ids={leadIds} bind:others={leadOthers} />
      {#if TEMPLATES[f.template]!.programme.length}
        <p class="muted">
          Starts with a programme of {TEMPLATES[f.template]!.programme.length} items, {TEMPLATES[f.template]!.tasks
            .length}
          tasks and a budget to fill in. Change anything afterwards.
        </p>
      {/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (starting = false)}>Cancel</button>
        <button class="btn btn-primary">Start planning</button>
      </div>
    </form>
  </Modal>
{/if}

<style>
  .planner {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    gap: 0.6rem;
  }
  .bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    margin: 0;
    font-size: var(--text-xl);
  }
  .plan {
    display: grid;
    gap: 0.15rem;
    text-align: left;
    padding: 0.75rem 1rem;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-left: 4px solid var(--c-brand);
    border-radius: var(--radius);
    color: inherit;
    cursor: pointer;
  }
  .plan.past {
    border-left-color: var(--c-border);
  }
  .status {
    justify-self: start;
    font-size: var(--text-sm);
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: var(--c-accent);
  }
  .s-ready {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0;
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    justify-self: start;
    cursor: pointer;
  }
  .error {
    color: var(--c-bad);
  }
</style>
