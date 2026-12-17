<script lang="ts">
  /**
   * The Planner: church events and funded projects, and their plans. Elders start a plan
   * (from a template, or by copying an earlier one); leaders work on it.
   */
  import { onDestroy } from 'svelte';
  import { collection, getDocs, onSnapshot, query, where, type Query, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { churchDate } from '../../../shared/attendance';
  import {
    TEMPLATES,
    countdown,
    datedTasks,
    isActivePlan,
    type PlanDoc,
    type TeamMember,
  } from '../../../shared/planner';
  import { addDays } from '../../../shared/attendance';
  import { DEFAULT_FUNDS, kwacha } from '../../../shared/finance';
  import { isElder, isTreasurer, type Role } from '../../../shared/roles';
  import { syncPlanActivity } from '../../lib/planActivity';
  import Plan from './Plan.svelte';
  import PeoplePicker from '../../lib/PeoplePicker.svelte';

  let { uid, roles, name, personId }: { uid: string; roles: Role[]; name: string; personId: string } = $props();

  const today = churchDate(Date.now());
  const elder = $derived(isElder(roles));
  // The Treasury may start a project (not an event); its lead then plans the rest.
  const treasuryOnly = $derived(!elder && isTreasurer(roles));
  const projectTemplate = TEMPLATES.findIndex((t) => t.kind === 'project');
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
  // "t3" a template, "p<id>" a copy of an earlier plan.
  let f = $state({ from: 't0', title: '', date: '', startTime: '', endTime: '', location: '', fund: '' });
  const template = $derived(f.from.startsWith('t') ? TEMPLATES[Number(f.from.slice(1))]! : null);
  const source = $derived(f.from.startsWith('p') ? plans.find((p) => p.id === f.from.slice(1)) : undefined);
  const kind = $derived(template?.kind ?? source?.kind ?? 'event');
  type Filter = 'all' | 'event' | 'project' | 'mine';
  let filter = $state<Filter>((sessionStorage.getItem('hmmi:plan-filter') as Filter | null) ?? 'all');
  const fits = (p: PlanDoc) => filter === 'all' || (filter === 'mine' ? !!p.members[personId] : p.kind === filter);
  let error = $state('');
  const stops: Unsubscribe[] = [];

  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const upcoming = $derived(
    plans.filter((p) => fits(p) && isActivePlan(p, today)).sort((a, b) => a.date.localeCompare(b.date)),
  );
  const past = $derived(
    plans.filter((p) => fits(p) && !isActivePlan(p, today)).sort((a, b) => b.date.localeCompare(a.date)),
  );
  const current = $derived(plans.find((p) => p.id === open) ?? null);
  const long = (d: string) =>
    !d
      ? 'date not set yet'
      : new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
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
      kind: d.kind === 'project' ? 'project' : 'event',
      fund: s(d.fund),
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
      summary: (d.summary as PlanDoc['summary']) ?? null,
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
          // The Treasury sees projects (to record gifts and pay for them), never event plans.
          ...(isTreasurer(roles) ? { projects: query(col, where('kind', '==', 'project')) } : {}),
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

  function pick(from: string) {
    const t = from.startsWith('t') ? TEMPLATES[Number(from.slice(1))]! : null;
    const p = from.startsWith('p') ? plans.find((x) => x.id === from.slice(1)) : undefined;
    const y = Number(today.slice(0, 4));
    f = {
      from,
      title: t?.title ?? (p ? `${p.title}` : ''),
      // A crossover is on 31 December.
      date: t?.name === 'Crossover night' ? `${today.slice(5) > '12-31' ? y + 1 : y}-12-31` : '',
      startTime: t?.startTime ?? p?.startTime ?? '',
      endTime: t?.endTime ?? p?.endTime ?? '',
      location: p?.location ?? '',
      fund: p?.fund ?? (t?.kind === 'project' ? 'Building Fund' : ''),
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
    if (!f.title.trim()) return void (error = `Give the ${kind} a name`);
    // A project's target date can wait until its resources are known.
    if (!f.date && kind !== 'project') return void (error = 'Choose the date');
    const id = crypto.randomUUID().slice(0, 12);
    const sync = await syncFor(uid);
    await sync.submit({
      path: `plans/${id}`,
      data: {
        kind,
        fund: kind === 'project' ? f.fund || null : null,
        title: f.title.trim().slice(0, 120),
        date: f.date || null,
        startTime: kind === 'project' ? null : f.startTime || null,
        endTime: kind === 'project' ? null : f.endTime || null,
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
    // An event is offered in Check-In for its day.
    if (kind === 'event')
      await syncPlanActivity(sync, {
        id,
        kind,
        title: f.title,
        date: f.date,
        startTime: f.startTime || null,
        endTime: f.endTime || null,
      });
    // The Treasury starts the project only: its tasks and budget are for the lead (or an Elder) to add.
    if (treasuryOnly) {
      starting = false;
      show(id);
      return;
    }
    // The programme, tasks and budget: from the template, or copied from the earlier plan
    // (tasks moved by as many days as the date moved; amounts kept, approvals not).
    let programme: {
      time?: string | null;
      item: string;
      whoIds?: string[];
      whoOthers?: string[];
      who?: string | null;
      notes?: string | null;
    }[] = template?.programme ?? [];
    // Without a date (a project waiting on its resources) the tasks have no due dates yet.
    let todo: {
      title: string;
      due: string | null;
      oldId?: string;
      parentId?: string | null;
      order?: number;
      budget?: number | null;
      time?: string | null;
      role?: 'programme' | null;
      transport?: boolean;
      whoIds?: string[];
      whoOthers?: string[];
      who?: string | null;
      notes?: string | null;
    }[] = template
      ? f.date
        ? datedTasks(template, f.date, today)
        : template.tasks.map((t) => ({ title: t.title, due: null }))
      : [];
    let lines: { item: string; amount?: number }[] = template?.budget ?? [];
    if (source) {
      const db = await getDb();
      const read = async (part: string): Promise<Record<string, unknown>[]> =>
        (await getDocs(collection(db, `plans/${source.id}/${part}`)).catch(() => null))?.docs.map((d) => ({
          ...d.data(),
          _id: d.id,
        })) ?? [];
      const shift = Math.round(
        (Date.parse(`${f.date}T12:00:00Z`) - Date.parse(`${source.date}T12:00:00Z`)) / 86_400_000,
      );
      programme = (await read('programme'))
        .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0))
        .map((x) => ({
          time: (x.time as string) ?? null,
          item: String(x.item ?? ''),
          whoIds: (x.whoIds as string[]) ?? [],
          whoOthers: (x.whoOthers as string[]) ?? [],
          who: (x.who as string) ?? null,
          notes: (x.notes as string) ?? null,
        }));
      // The tasks keep their tree (each item under the same task), with new ids.
      todo = (await read('tasks')).map((x) => {
        const tree = {
          oldId: String(x._id),
          parentId: typeof x.parentId === 'string' ? x.parentId : null,
          order: Number(x.order ?? 0),
          budget: typeof x.budget === 'number' ? x.budget : null,
          time: typeof x.time === 'string' ? x.time : null,
          transport: x.transport === true,
          role: x.role === 'programme' ? ('programme' as const) : null,
        };
        if (!f.date || !source.date || typeof x.due !== 'string' || !x.due)
          return { title: String(x.title ?? ''), due: null, ...tree };
        const due = addDays(x.due, shift);
        return { title: String(x.title ?? ''), due: due < today ? today : due, ...tree };
      });
      lines = (await read('budget')).map((x) => ({ item: String(x.item ?? ''), amount: Number(x.amount ?? 0) }));
    }
    // Everything goes into the one task tree: the programme is a task marked as the Order of
    // Service with its items under it, and what is to be bought or hired, items with their price.
    if (programme.length) {
      todo.push({ title: 'Programme', due: null, oldId: '#prog', parentId: null, order: 5, role: 'programme' });
      for (const [i, p] of programme.entries())
        todo.push({
          title: p.item,
          due: null,
          oldId: `#prog${i}`,
          parentId: '#prog',
          order: (i + 1) * 10,
          time: p.time ?? null,
          whoIds: p.whoIds ?? [],
          whoOthers: p.whoOthers ?? [],
          who: p.who ?? null,
          notes: p.notes ?? null,
        });
    }
    if (lines.length) {
      todo.push({ title: 'Things to buy or hire', due: null, oldId: '#buy', parentId: null, order: 990 });
      for (const [i, b] of lines.entries())
        todo.push({
          title: b.item,
          due: null,
          oldId: `#buy${i}`,
          parentId: '#buy',
          order: (i + 1) * 10,
          budget: b.amount && b.amount > 0 ? b.amount : null,
        });
    }
    const newIds = new Map(todo.map((x, i) => [x.oldId ?? `#${i}`, crypto.randomUUID().slice(0, 12)]));
    for (const [i, x] of todo.entries())
      await sync.submit({
        path: `plans/${id}/tasks/${newIds.get(x.oldId ?? `#${i}`)}`,
        data: {
          title: x.title,
          whoIds: x.whoIds ?? [],
          whoOthers: x.whoOthers ?? [],
          who: x.who ?? null,
          due: x.due,
          done: false,
          parentId: (x.parentId && newIds.get(x.parentId)) || null,
          order: Math.round(x.order ?? (i + 1) * 10),
          budget: x.budget ?? null,
          time: x.time ?? null,
          confirmed: false,
          role: x.role ?? null,
          notes: x.notes ?? null,
          transport: x.transport === true,
        },
        label: `Task: ${x.title}`,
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
      {#if elder || (treasuryOnly && projectTemplate >= 0)}
        <button
          class="btn btn-primary"
          onclick={() => {
            pick(elder ? 't0' : `t${projectTemplate}`);
            leadIds = [];
            leadOthers = [];
            starting = true;
          }}
        >
          {elder ? '+ New plan' : '+ New project'}
        </button>
      {/if}
    </div>
    <div class="filters" role="group" aria-label="Show">
      {#each [['all', 'All'], ['event', 'Events'], ['project', 'Projects'], ['mine', 'My teams']] as [k, label] (k)}
        <button
          aria-pressed={filter === k}
          class:on={filter === k}
          onclick={() => {
            filter = k as Filter;
            sessionStorage.setItem('hmmi:plan-filter', k);
          }}
        >
          {label}
        </button>
      {/each}
    </div>
    {#if !ready}
      <p class="muted" aria-busy="true">Opening…</p>
    {:else if !upcoming.length}
      <p class="muted">
        {filter === 'all' ? 'Nothing being planned.' : 'Nothing here.'}
        {elder && filter !== 'mine' ? 'Tap “+ New plan” to start one, for example the crossover night.' : ''}
      </p>
    {/if}
    {#each upcoming as p (p.id)}
      <button class="plan" onclick={() => show(p.id)} data-testid="plan">
        <b>
          {#if p.kind === 'project'}<span class="tag">Project</span>
          {/if}{p.title}
        </b>
        <span class="muted">
          {p.kind === 'project' ? `Target ${long(p.date)}${p.fund ? ` · ${p.fund}` : ''}` : long(p.date)}{p.startTime
            ? ` · ${p.startTime}`
            : ''} · {countdown(p.date, today)}
        </span>
        <div class="card-foot">
          <span class="status s-{p.status}">
            {p.status === 'ready' ? 'Ready' : p.status === 'cancelled' ? 'Cancelled' : 'Planning'}
          </span>
          {#if p.summary && p.summary.total > 0}
            <span class="pill" data-testid="plan-pct">{p.summary.pct}% done</span>
            {#if p.summary.est > 0}<span class="pill">{kwacha(p.summary.est)}</span>{/if}
            <span class="pill h-{p.summary.health}">
              {p.summary.waitingApprovalCount
                ? `${p.summary.waitingApprovalCount} for Elders`
                : p.summary.overdueCount
                  ? `${p.summary.overdueCount} overdue`
                  : p.summary.health === 'on-track'
                    ? 'On track'
                    : 'Needs attention'}
            </span>
          {/if}
        </div>
      </button>
    {/each}
    {#if past.length}
      <button class="link" onclick={() => (showPast = !showPast)}>
        {showPast ? 'Hide' : 'Show'} past and finished ({past.length})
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
  <Modal title={treasuryOnly ? 'New project' : 'New plan'} onclose={() => (starting = false)}>
    <form class="form" onsubmit={start}>
      {#if treasuryOnly}
        <p class="muted">
          The Project lead (or an Elder) then adds the tasks and the budget for the Elders to approve.
        </p>
      {:else}
        <label class="stack">
          Start from
          <select value={f.from} onchange={(e) => pick(e.currentTarget.value)}>
            <optgroup label="A template">
              {#each TEMPLATES as t, i (t.name)}<option value="t{i}">{t.name}</option>{/each}
            </optgroup>
            {#if plans.length}
              <optgroup label="A copy of an earlier plan">
                {#each [...plans].sort((a, b) => b.date.localeCompare(a.date)) as p (p.id)}
                  <option value="p{p.id}">{p.title}{p.date ? ` (${p.date.slice(0, 4)})` : ''}</option>
                {/each}
              </optgroup>
            {/if}
          </select>
        </label>
      {/if}
      <label class="stack">
        {kind === 'project' ? 'Project' : 'Event'}
        <input bind:value={f.title} maxlength="120" autocomplete="off" />
      </label>
      {#if kind === 'project'}
        <div class="grid">
          <label>
            Target date (optional)
            <input type="date" bind:value={f.date} min={today} />
          </label>
          <label>
            Fund
            <select bind:value={f.fund}>
              {#each DEFAULT_FUNDS as fd (fd.name)}<option value={fd.name}>{fd.name}</option>{/each}
            </select>
          </label>
        </div>
      {:else}
        <div class="grid">
          <label>Date <input type="date" bind:value={f.date} min={today} /></label>
          <label>Starts <input type="time" bind:value={f.startTime} /></label>
          <label>Ends <input type="time" bind:value={f.endTime} /></label>
          <label>
            Where <input bind:value={f.location} maxlength="200" autocomplete="off" placeholder="Main church" />
          </label>
        </div>
      {/if}
      <PeoplePicker label="Project lead (can add the rest of the team)" bind:ids={leadIds} bind:others={leadOthers} />
      {#if source}
        <p class="muted">
          Copies its programme, tasks (moved to the new date) and budget items (to be approved again). Change anything
          afterwards.
        </p>
      {:else if template && (template.programme.length || template.tasks.length)}
        <p class="muted">
          Starts with {template.programme.length ? `a programme of ${template.programme.length} items, ` : ''}{template
            .tasks.length} tasks and a budget to fill in. Change anything afterwards.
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
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .filters button {
    min-height: 36px;
    padding: 0 0.85rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-surface);
    font-weight: 600;
    font-size: var(--text-sm);
  }
  .filters button.on {
    background: var(--c-brand);
    border-color: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .tag {
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    background: var(--c-accent);
    color: var(--c-brand);
    font-size: 0.8125rem;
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
  .card-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin-top: 0.25rem;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    font-size: 0.78rem;
    font-weight: 600;
    background: var(--c-bg);
    color: var(--c-muted);
    font-variant-numeric: tabular-nums;
  }
  .pill.h-on-track {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .pill.h-attention {
    background: color-mix(in srgb, var(--c-wait) 15%, var(--c-surface));
    color: var(--c-wait);
  }
  .pill.h-blocked {
    background: color-mix(in srgb, var(--c-bad) 14%, var(--c-surface));
    color: var(--c-bad);
  }
</style>
