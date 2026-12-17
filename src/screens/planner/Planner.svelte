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
  import Icon from '../../lib/Icon.svelte';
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
  let search = $state('');
  const found = (p: PlanDoc) =>
    !search.trim() ||
    [p.title, p.location ?? '', ...Object.values(p.members).map((m) => m.name)]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  const upcoming = $derived(
    plans.filter((p) => fits(p) && found(p) && isActivePlan(p, today)).sort((a, b) => a.date.localeCompare(b.date)),
  );
  // The Planner's own summary, added up from each plan's (kept by the server).
  const totals = $derived.by(() => {
    const live = plans.filter((p) => isActivePlan(p, today));
    const done = live.reduce((a, p) => a + (p.summary?.done ?? 0), 0);
    const total = live.reduce((a, p) => a + (p.summary?.total ?? 0), 0);
    return {
      done,
      total,
      pct: total ? Math.round((done / total) * 100) : 0,
      budget: live.reduce((a, p) => a + (p.summary?.est ?? 0), 0),
      transport: live.reduce((a, p) => a + (p.summary?.transport ?? 0), 0),
    };
  });
  const leadOf = (p: PlanDoc) => Object.values(p.members).find((m) => m.rights.includes('lead'))?.name ?? '';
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
    <!-- One header for the Planner: how far along everything is, its budget and transport. -->
    <header class="phead">
      <div class="ph-row">
        <div>
          <h2 id="pl-title" class="ph-kicker">Planner</h2>
          <p class="ph-sub">Events and projects · tap one to open it</p>
        </div>
        <span class="pct-pill">{totals.pct}% ({totals.done}/{totals.total})</span>
      </div>
      <div class="chips">
        <span class="chip money"><Icon name="wallet" size={14} />Total budget: <b>{kwacha(totals.budget)}</b></span>
        <span class="chip trans" class:zero={!totals.transport}>
          <Icon name="bus" size={14} />{totals.transport} transport item{totals.transport === 1 ? '' : 's'}
        </span>
      </div>
      <div class="tile-bar" aria-hidden="true"><span style="width: {totals.pct}%"></span></div>
    </header>
    <label class="search">
      <Icon name="search" size={16} />
      <input
        type="search"
        bind:value={search}
        placeholder="Search events, projects, names…"
        aria-label="Search the Planner"
      />
    </label>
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
    <section class="tray" aria-label="Events and projects">
      <div class="tray-head">
        <span>Planner ({upcoming.length})</span>
        {#if elder || (treasuryOnly && projectTemplate >= 0)}
          <button
            class="new-card"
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
      {#if !ready}
        <p class="tray-empty" aria-busy="true">Opening…</p>
      {:else if !upcoming.length}
        <p class="tray-empty">
          {search.trim() ? 'Nothing matches.' : filter === 'all' ? 'Nothing being planned.' : 'Nothing here.'}
          {elder && filter !== 'mine' && !search.trim() ? 'Tap “+ New plan” to start one.' : ''}
        </p>
      {/if}
      <div class="covers">
        {#each upcoming as p (p.id)}
          {@const sm = p.summary}
          <button class="cover" onclick={() => show(p.id)} data-testid="plan">
            <span class="cv-top">
              <span class="cv-ic" class:project={p.kind === 'project'}>
                <Icon name={p.kind === 'project' ? 'work' : 'calendar'} size={20} />
              </span>
              <span class="cv-main">
                <span class="cv-kind" class:project={p.kind === 'project'}>
                  {p.kind === 'project' ? 'Project' : 'Event'}
                </span>
                <b class="cv-title">{p.title}</b>
                <span class="cv-sub">
                  {[
                    leadOf(p),
                    p.kind === 'project' ? `Target ${long(p.date)}` : long(p.date),
                    p.date ? countdown(p.date, today) : '',
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </span>
              </span>
              <span class="cv-chev" aria-hidden="true">›</span>
            </span>
            <span class="cv-foot">
              <span class="chips">
                <span class="chip money" class:zero={!sm?.est}>
                  <Icon name="wallet" size={12} />{kwacha(sm?.est ?? 0)}
                </span>
                {#if sm?.transport}<span class="chip trans">
                    <Icon name="bus" size={12} />{sm.transport}
                  </span>{:else}<span class="cv-none">No transport</span>{/if}
              </span>
              <span class="cv-done">
                {#if sm && sm.total > 0}<span data-testid="plan-pct">{sm.pct}% done</span> · {sm.done}/{sm.total}{:else}No
                  tasks yet{/if}
              </span>
            </span>
            <span class="tile-bar" aria-hidden="true"><span style="width: {sm?.pct ?? 0}%"></span></span>
          </button>
        {/each}
      </div>
    </section>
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

  .plan.past {
    border-left-color: var(--c-border);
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

  /* The Planner's covers (after the planner mock-up): one header, then a dark tray of covers. */
  .phead {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 1rem;
    padding: 0.8rem 0.9rem;
    display: grid;
    gap: 0.5rem;
  }
  .ph-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .ph-kicker {
    margin: 0;
    font-size: 0.8rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #047857;
  }
  .ph-sub {
    margin: 0.1rem 0 0;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .pct-pill {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--c-brand);
    background: var(--c-accent);
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    white-space: nowrap;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.15rem 0.5rem;
    border-radius: 0.4rem;
    font-size: 0.75rem;
    font-weight: 600;
    border: 1px solid var(--c-border);
    background: var(--c-bg);
    color: var(--c-muted);
  }
  .chip.money {
    color: #047857;
    background: #ecfdf5;
    border-color: #a7f3d0;
  }
  .chip.trans {
    color: #92400e;
    background: #fffbeb;
    border-color: #fde68a;
  }
  .chip.zero {
    color: var(--c-muted);
    background: var(--c-bg);
    border-color: var(--c-border);
  }
  .tile-bar {
    display: block;
    height: 6px;
    border-radius: 999px;
    background: #f1f5f9;
    overflow: hidden;
  }
  .tile-bar > span {
    display: block;
    height: 100%;
    background: #2563eb;
    border-radius: 999px;
  }
  .search {
    position: relative;
    display: flex;
    align-items: center;
    color: var(--c-muted);
  }
  .search :global(svg) {
    position: absolute;
    left: 0.7rem;
    pointer-events: none;
  }
  .search input {
    width: 100%;
    min-height: 44px;
    padding-left: 2.1rem;
    border-radius: 0.75rem;
  }
  .tray {
    background: #232528;
    border: 1px solid #3a3d42;
    border-radius: 1rem;
    padding: 0.8rem;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.05),
      0 8px 24px rgba(15, 23, 42, 0.14);
  }
  .tray-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin: 0 0.15rem 0.7rem;
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: #9ca3af;
  }
  .new-card {
    min-height: 36px;
    padding: 0 0.75rem;
    border: 0;
    border-radius: 0.5rem;
    background: #059669;
    color: #fff;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 700;
    text-transform: none;
    letter-spacing: 0;
    cursor: pointer;
  }
  .tray-empty {
    margin: 0;
    padding: 1.2rem;
    text-align: center;
    color: #d1d5db;
    background: rgba(255, 255, 255, 0.05);
    border-radius: 0.75rem;
  }
  .covers {
    display: grid;
    gap: 0.6rem;
  }
  @media (min-width: 720px) {
    .covers {
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    }
  }
  .cover {
    display: grid;
    gap: 0.55rem;
    width: 100%;
    padding: 0.85rem 0.9rem;
    border: 2px solid transparent;
    border-radius: 0.75rem;
    background: #fff;
    color: #111827;
    font: inherit;
    text-align: left;
    cursor: pointer;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
    transition:
      transform 160ms cubic-bezier(0.2, 0, 0, 1),
      box-shadow 160ms ease,
      border-color 160ms ease;
  }
  .cover:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 18px rgba(0, 0, 0, 0.28);
    border-color: #93c5fd;
  }
  .cover:active {
    transform: scale(0.985);
  }
  .cv-top {
    display: flex;
    align-items: flex-start;
    gap: 0.7rem;
  }
  .cv-ic {
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 0.75rem;
    background: #f1f5f9;
    color: #1d4ed8;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .cv-ic.project {
    color: #047857;
  }
  .cv-main {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 0.15rem;
  }
  .cv-kind {
    justify-self: start;
    font-size: 0.62rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    color: #1d4ed8;
    background: #eff6ff;
    border: 1px solid #bfdbfe;
  }
  .cv-kind.project {
    color: #047857;
    background: #ecfdf5;
    border-color: #a7f3d0;
  }
  .cv-title {
    font-size: 1rem;
    line-height: 1.25;
  }
  .cv-sub {
    font-size: 0.75rem;
    color: #64748b;
  }
  .cv-chev {
    font-size: 1.4rem;
    color: #94a3b8;
    line-height: 1;
  }
  .cv-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    padding-top: 0.5rem;
    border-top: 1px solid #f1f5f9;
  }
  .cv-none {
    font-size: 0.7rem;
    color: #94a3b8;
  }
  .cv-done {
    font-size: 0.75rem;
    font-weight: 600;
    color: #475569;
  }
  @media (prefers-reduced-motion: reduce) {
    .cover {
      transition: none;
    }
  }
</style>
