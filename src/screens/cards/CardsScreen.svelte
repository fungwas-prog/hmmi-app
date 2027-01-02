<script lang="ts">
  import { showDate } from '../../../shared/dates';
  import Loading from '../../lib/Loading.svelte';
  import Empty from '../../lib/Empty.svelte';
  /**
   * The Planner: church events and projects as cards inside cards. One line of totals, then
   * the cards; a card's Details page, or a list (what to sort out, transport, reminders, the
   * program), takes their place. Someone who only helps starts with their own jobs.
   */
  import './cards.css';
  import { onDestroy, tick, untrack } from 'svelte';
  import { closed, opened } from '../../lib/back';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { CardsData } from '../../lib/data/cards.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { isActivePlan } from '../../../shared/planner';
  import { addDays } from '../../../shared/attendance';
  import {
    bucketOf,
    kwachaShort,
    liveDates,
    namesOn,
    placesLeft,
    planState,
    asks,
    transportOf,
    type CardType,
  } from '../../../shared/cards';
  import { isElder, isTreasurer, type Role, type Tab } from '../../../shared/roles';
  import CardRow from './CardRow.svelte';
  import CardDetail from './CardDetail.svelte';
  import PlanDetail from './PlanDetail.svelte';
  import Lists from './Lists.svelte';
  import MyJobs from './MyJobs.svelte';
  import Program from './Program.svelte';
  import Ask from './Ask.svelte';
  import Budget from './Budget.svelte';
  import Away from './Away.svelte';
  import Checkin from './Checkin.svelte';
  import AddCard from './AddCard.svelte';
  import NamePick from './NamePick.svelte';
  import type { Entry, Nav } from './nav';

  let {
    uid,
    roles,
    personId,
    name,
    ongo,
  }: { uid: string; roles: Role[]; name?: string; personId: string; ongo?: (t: Tab) => void } = $props();

  let data = $state<CardsData | null>(null);
  // svelte-ignore state_referenced_locally
  void Promise.all([getDb(), syncFor(uid)]).then(
    ([db, sync]) => (data = new CardsData(db, sync, uid, roles, personId, name ?? '')),
  );
  onDestroy(() => data?.close());

  // Where we are, kept for the session (coming back opens the same place).
  type View = 'tree' | 'mine' | 'blockers' | 'transport' | 'reminders' | 'program' | 'who' | 'ask' | 'budget' | 'check';
  const saved = JSON.parse(sessionStorage.getItem('hmmi:cards') ?? '{}') as {
    view?: View;
    plan?: string;
    card?: string | null;
    proj?: string;
    who?: string;
    open?: string[];
    scope?: { planId: string; cardId: string | null } | null;
    from?: View;
    whole?: boolean;
    linked?: boolean;
  };
  let view = $state<View>(saved.view ?? 'tree');
  let cur = $state<{ plan: string; card: string | null } | null>(
    saved.plan ? { plan: saved.plan, card: saved.card ?? null } : null,
  );
  let from = $state<View>(saved.from ?? 'tree');
  let proj = $state(saved.proj ?? '');
  let who = $state(saved.who ?? '');
  let scope = $state<{ planId: string; cardId: string | null } | null>(saved.scope ?? null);
  let open = $state<Set<string>>(new Set(saved.open ?? []));
  let firstOpen = !saved.open;
  let q = $state('');
  let showPast = $state(false);
  let more = $state(false);
  // A helper who asked for the whole plan, past their own jobs.
  let whole = $state(saved.whole ?? false);
  $effect(() => {
    // Nothing to open yet (not on an event): the first one still starts open when it comes.
    const opened = open.size || !firstOpen ? [...open] : undefined;
    sessionStorage.setItem(
      'hmmi:cards',
      JSON.stringify({ view, plan: cur?.plan, card: cur?.card, proj, who, open: opened, scope, from, whole }),
    );
  });

  const today = churchDate(Date.now());
  const elder = $derived(isElder(roles));
  const entries = $derived(
    data
      ? data.plans
          .map((plan) => ({ plan, access: data!.access(plan) }))
          .filter((x) => x.access.see)
          .map((x): Entry => ({ ...x, tree: data!.treeFor(x.plan) }))
      : [],
  );
  // Whoever keeps a plan puts right, once, who may change its cards.
  $effect(() => {
    for (const e of entries) if (e.access.edit && data?.loaded[e.plan.id]) void data.healEditors(e.plan);
  });
  // …and tells Check-In who has which job at an event that is on now (job names only).
  $effect(() => {
    for (const e of entries) if (e.access.details && data?.loaded[e.plan.id]) void data.tellDoor(e.plan);
  });
  const active = $derived(
    entries
      .filter((e) => isActivePlan(e.plan, today))
      .sort((a, b) => (a.plan.date || '9').localeCompare(b.plan.date || '9')),
  );
  const past = $derived(
    entries.filter((e) => !isActivePlan(e.plan, today)).sort((a, b) => b.plan.date.localeCompare(a.plan.date)),
  );
  const shown = $derived(proj ? entries.filter((e) => e.plan.id === proj) : active);
  // Events that are over and were never closed, for whoever keeps them (the last three months).
  const toClose = $derived(
    past.filter(
      (e) =>
        e.plan.kind === 'event' &&
        e.access.edit &&
        !['done', 'cancelled'].includes(e.plan.status) &&
        e.plan.date >= addDays(today, -92),
    ),
  );
  // The first time, each event and project starts open.
  $effect(() => {
    if (firstOpen && active.length) {
      firstOpen = false;
      open = new Set(active.map((e) => `${e.plan.id}/`));
    }
  });

  const nav: Nav = {
    isOpen: (k) => open.has(k),
    toggle(k) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never changed in place
      const n = new Set(open);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      open = n;
    },
    details(planId, cardId) {
      if (!cur) from = view === 'tree' ? 'tree' : view;
      cur = { plan: planId, card: cardId };
      if (!(split && view === 'tree')) scrollTo(0, 0);
    },
    blockers(planId, cardId) {
      cur = null;
      scope = planId ? { planId, cardId } : null;
      view = 'blockers';
      scrollTo(0, 0);
    },
    who(name) {
      cur = null;
      who = name;
      view = 'who';
      scrollTo(0, 0);
    },
  };
  function go(v: View) {
    cur = null;
    more = false;
    view = v;
    scope = null;
    scrollTo(0, 0);
  }
  function back() {
    cur = null;
    view = from;
    scrollTo(0, 0);
  }
  // The phone's Back: out of a card's or event's page, then out of a list, to the cards.
  let backSteps: number[] = [];
  $effect(() => {
    const depth = (view !== 'tree' ? 1 : 0) + (cur && !beside ? 1 : 0);
    untrack(() => {
      while (backSteps.length < depth) {
        const id = opened(() => {
          backSteps = backSteps.filter((x) => x !== id);
          if (cur) back();
          else go('tree');
        });
        backSteps = [...backSteps, id];
      }
      while (backSteps.length > depth) {
        closed(backSteps.at(-1)!);
        backSteps = backSteps.slice(0, -1);
      }
    });
  });
  onDestroy(() => backSteps.forEach(closed));
  const backLabel = $derived(
    from === 'blockers'
      ? 'Back to what to sort out'
      : from === 'transport'
        ? 'Back to transport'
        : from === 'reminders'
          ? 'Back to reminders'
          : from === 'who'
            ? `Back to ${who}`
            : from === 'program'
              ? 'Back to the programme'
              : from === 'ask'
                ? 'Back to who is coming'
                : from === 'mine'
                  ? 'Back to my jobs'
                  : 'Back to planner',
  );

  // The numbers at the top.
  const totals = $derived.by(() => {
    const t = { cost: 0, paid: 0, bal: 0, sort: 0, done: 0, total: 0, tr: 0, trAmt: 0, rem: 0, over: 0 };
    const weekOn = addDays(today, 7);
    for (const e of shown) {
      const r = e.tree.total();
      t.cost += r.cost;
      t.paid += r.paid;
      t.bal += r.bal;
      t.done += r.done;
      t.total += r.total;
      for (const c of e.tree.cards) {
        if (!e.tree.perm(c.id).see) continue;
        if (e.tree.blockers(c).length) t.sort++;
        const x = transportOf(c, e.tree.moneyOn(c.id));
        if (x.needed) {
          t.tr++;
          t.trAmt += x.amount;
        }
        if (!c.done)
          for (const d of liveDates(c, e.tree)) {
            const b = bucketOf(d.date, today, weekOn);
            if (b === 'overdue') t.over++;
            if (b === 'overdue' || b === 'today') t.rem++;
          }
      }
    }
    return t;
  });
  const money = $derived(shown.some((e) => e.access.money));
  const pct = $derived(totals.total ? Math.round((totals.done / totals.total) * 100) : 0);

  // People still to say whether they are coming, on the events I keep.
  const toAsk = $derived(
    shown
      .filter((e) => e.access.edit && isActivePlan(e.plan, today))
      .reduce((n, e) => n + asks(e.tree).filter((a) => a.open).length, 0),
  );

  // My jobs: the cards I am on. Someone who runs nothing here starts with them.
  const myJobs = $derived(
    active.reduce(
      (n, e) =>
        n +
        e.tree.cards.filter((c) => !c.done && e.tree.perm(c.id).see && namesOn(c).some((x) => x.personId === data!.me))
          .length,
      0,
    ),
  );
  const helper = $derived(
    active.length > 0 &&
      !(elder && !data?.as) &&
      !active.some((e) => e.access.edit || e.access.details || e.access.team),
  );
  const onAny = $derived(active.some((e) => e.tree.cards.some((c) => namesOn(c).some((x) => x.personId === data!.me))));
  const loading = $derived(helper && active.some((e) => !data!.loaded[e.plan.id]));
  // A helper with no job yet still lands on their own page when a card is asking for people.
  const wantedAny = $derived(active.some((e) => data!.tree(e.plan).cards.some((c) => placesLeft(c) > 0)));
  const startMine = $derived(helper && (onAny || wantedAny) && !whole);

  // Search: cards by name, type, people, suppliers, notes or anything typed in.
  const found = $derived.by(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return shown.flatMap((e) =>
      e.tree
        .walk()
        .map((id) => e.tree.byId.get(id)!)
        .filter((c) => e.tree.perm(c.id).see)
        .filter((c) =>
          [c.title, c.notes ?? '', ...Object.values(c.d).map(String), ...c.people.map((p) => p.name)]
            .join(' ')
            .toLowerCase()
            .includes(s),
        )
        .map((c) => ({ e, c })),
    );
  });

  // Starting an event or project (Elders; the Treasury starts projects).
  let starting = $state(false);
  let f = $state({
    kind: 'event' as 'event' | 'project',
    title: '',
    date: '',
    location: '',
    lead: '',
    leadId: null as string | null,
  });
  let error = $state('');
  const canStart = $derived(elder || isTreasurer(roles));
  async function start(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (!f.title.trim()) return void (error = `Give the ${f.kind} a name`);
    if (!f.date && f.kind === 'event') return void (error = 'Choose the date');
    const id = await data!.startPlan({ ...f, leadId: f.leadId });
    starting = false;
    open = new Set([...open, `${id}/`]);
    f = { kind: 'event', title: '', date: '', location: '', lead: '', leadId: null };
  }

  // View as: whoever manages a plan's team sees the planner as someone on it does.
  const canViewAs = $derived(!data?.as && (elder || entries.some((e) => e.access.team)));
  const viewable = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built fresh each time
    const m = new Map<string, string>();
    for (const e of entries) {
      for (const [pid, x] of Object.entries(e.plan.members)) m.set(pid, data!.nameOf(pid) || x.name);
      for (const c of e.tree.cards) for (const p of c.people) if (p.personId) m.set(p.personId, p.name);
    }
    m.delete(personId);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  });
  function viewAs(pid: string) {
    const name = viewable.find(([id]) => id === pid)?.[1] ?? '';
    data!.as = pid ? { id: pid, name } : null;
    whole = false;
    more = false;
    cur = null;
    view = 'tree';
    scrollTo(0, 0);
  }

  const current = $derived(cur ? entries.find((e) => e.plan.id === cur!.plan) : undefined);
  // Come by a link from a message: should the event or card not be there for this person (not
  // on it, or it has gone), they are told, and see the Planner as usual.
  let byLink = saved.linked === true;
  let linkNote = $state('');
  $effect(() => {
    if (!byLink || !data?.ready || loading) return;
    // (Its cards are still on their way.)
    if (cur && current && !data.loaded[cur.plan]) return;
    byLink = false;
    if (!cur) return;
    if (!current) {
      cur = null;
      linkNote = 'That event is not open to you, or is no longer there.';
    } else if (cur.card && !current.tree.byId.has(cur.card)) {
      cur = { plan: cur.plan, card: null };
      linkNote = 'That card is not open to you, or is no longer there. This is its event.';
    }
  });
  // On a wide screen a card's details open beside the cards, not in their place.
  const splitQuery = matchMedia('(min-width: 1280px)');
  let split = $state(splitQuery.matches);
  splitQuery.addEventListener('change', (e) => (split = e.matches));
  const beside = $derived(split && !!cur && !!current && view === 'tree');
  const long = (d: string) => (d ? showDate(d, 'dayWY') : 'no date yet');
  function addTop(e: Entry, title: string, type: CardType, pid: string | null) {
    void data!.add(e.plan, null, title, type, pid ? { d: { personId: pid } } : {});
  }
  /** Opens the form for a new event or project, in view and ready to type in. */
  async function startNew() {
    starting = true;
    await tick();
    document.querySelector<HTMLElement>('[data-testid="start-plan"]')?.scrollIntoView({ block: 'center' });
    document.getElementById('np-title')?.focus();
  }
</script>

<section
  class="cards"
  class:wide={beside}
  aria-labelledby="cards-title"
  data-testid="planner"
  data-ready={!!data?.ready && !loading}
>
  <h2 id="cards-title" class="visually-hidden">Planner</h2>
  {#if linkNote}
    <p class="hint" role="status" data-testid="link-note">
      {linkNote}
      <button type="button" class="link" onclick={() => (linkNote = '')}>OK</button>
    </p>
  {/if}
  {#snippet detail()}
    {#if data && cur && current}
      {#if cur.card && current.tree.byId.has(cur.card)}
        {#key cur.card}
          <CardDetail
            {data}
            plan={current.plan}
            tree={current.tree}
            access={current.access}
            id={cur.card}
            {nav}
            onback={back}
            {backLabel}
            onapprovals={ongo ? () => ongo('expenses') : undefined}
          />
        {/key}
      {:else}
        <PlanDetail {data} plan={current.plan} tree={current.tree} access={current.access} {nav} onback={back} />
      {/if}
    {/if}
  {/snippet}
  {#if data?.as}
    <div class="actbox" data-testid="viewing-as">
      <div class="phead">
        <span class="ttl">
          Viewing as {data.as.name}<small>
            This is what they see and can change. Changes you make here are real, made by you.
          </small>
        </span>
        <button type="button" class="btn sm" onclick={() => viewAs('')}>Back to yourself</button>
      </div>
    </div>
  {/if}
  {#if !data || !data.ready || (loading && !cur)}
    <Loading label="Opening the planner…" />
  {:else if cur && current && !beside}
    {@render detail()}
  {:else if view === 'program'}
    <Program {data} entries={shown} {nav} onback={() => go('tree')} />
  {:else if view === 'ask'}
    <Ask {data} entries={shown} {nav} onback={() => go('tree')} />
  {:else if view === 'budget'}
    <Budget entries={shown} {nav} onback={() => go('tree')} />
  {:else if view === 'check'}
    <Checkin {data} entries={shown} {nav} onback={() => go('tree')} />
  {:else if view === 'mine' || (view === 'tree' && startMine)}
    {#if !startMine}<button type="button" class="btn sm" onclick={() => go('tree')}>← Back to planner</button>{/if}
    <MyJobs {data} entries={active} {nav} />
    {#if startMine}
      <button type="button" class="btn sm" onclick={() => (whole = true)}>See the event as cards ›</button>
    {/if}
  {:else if view !== 'tree'}
    <Lists {data} entries={shown} kind={view} {scope} {who} {nav} onback={() => go('tree')} />
  {:else}
    <div class="split" class:two={beside}>
      <div class="left">
        {#if whole && helper && onAny}
          <button type="button" class="btn sm" onclick={() => (whole = false)}>← My jobs</button>
        {/if}
        <div class="find">
          <input type="search" bind:value={q} placeholder="Search cards, people…" aria-label="Search the planner" />
          <button type="button" class="btn" aria-expanded={more} aria-controls="pl-more" onclick={() => (more = !more)}>
            Options {more ? '▴' : '▾'}
          </button>
        </div>
        {#if more}
          <div class="pbox" id="pl-more" data-testid="planner-more">
            <div class="bar">
              <button type="button" class="btn sm" onclick={() => go('program')}>Programme ›</button>
              <button type="button" class="btn sm" onclick={() => go('transport')}>
                Transport{totals.tr ? ` ${totals.tr}${money ? ` · ${kwachaShort(totals.trAmt)}` : ''}` : ''} ›
              </button>
              {#if money}<button type="button" class="btn sm" onclick={() => go('budget')}>Budget ›</button>{/if}
              {#if shown.some((e) => e.access.edit)}
                <button type="button" class="btn sm" onclick={() => go('check')}>Check on jobs ›</button>
              {/if}
              {#if ongo}<button type="button" class="btn sm" onclick={() => ongo('expenses')}>Approvals ›</button>{/if}
              <button
                type="button"
                class="btn sm"
                onclick={() =>
                  (open = new Set(
                    shown.flatMap((e) => [
                      `${e.plan.id}/`,
                      ...e.tree.cards.filter((c) => e.tree.kids(c.id).length).map((c) => `${e.plan.id}/${c.id}`),
                    ]),
                  ))}
              >
                Open all
              </button>
              <button type="button" class="btn sm" onclick={() => (open = new Set())}>Close all</button>
            </div>
            <div class="actrow">
              {#if entries.length > 1 || proj}
                <label for="projsel">Show</label>
                <select id="projsel" bind:value={proj}>
                  <option value="">All current events and projects</option>
                  {#each active as e (e.plan.id)}<option value={e.plan.id}>{e.plan.title}</option>{/each}
                  {#each past as e (e.plan.id)}<option value={e.plan.id}>{e.plan.title} (past)</option>{/each}
                </select>
              {/if}
              {#if canViewAs && viewable.length}
                <label for="viewas">View as</label>
                <select id="viewas" value="" onchange={(ev) => viewAs(ev.currentTarget.value)}>
                  <option value="">Yourself</option>
                  {#each viewable as [pid, n] (pid)}<option value={pid}>{n}</option>{/each}
                </select>
              {/if}
            </div>
            <Away {data} />
          </div>
        {/if}
        {#if proj}
          <div class="actrow">
            Only {entries.find((e) => e.plan.id === proj)?.plan.title ?? 'one event'}
            <button type="button" class="btn sm" onclick={() => (proj = '')}>Show all</button>
          </div>
        {/if}
        {#if totals.total}
          <div class="prog" data-testid="planner-summary">
            <div><i style="width:{pct}%"></i></div>
            <span>
              {totals.done} of {totals.total} done{#if money && totals.cost}&nbsp;· {kwachaShort(totals.paid)} paid of
                {kwachaShort(totals.cost)}{/if}
            </span>
          </div>
          <div class="bar">
            {#if totals.sort}
              <button type="button" class="btn sm" onclick={() => nav.blockers(proj, null)}>
                To sort out {totals.sort} ›
              </button>
            {/if}
            <button
              type="button"
              class="btn sm"
              class:danger={totals.over > 0}
              aria-label="Reminders: {totals.over} overdue, {totals.rem - totals.over} today"
              onclick={() => go('reminders')}
            >
              {totals.over ? `Overdue ${totals.over}` : `Reminders${totals.rem ? ` ${totals.rem}` : ''}`} ›
            </button>
            {#if toAsk}
              <button type="button" class="btn sm" onclick={() => go('ask')}>Who is coming? {toAsk} ›</button>
            {/if}
            {#if myJobs && !helper}
              <button type="button" class="btn sm" onclick={() => go('mine')}>My jobs {myJobs} ›</button>
            {/if}
          </div>
        {/if}

        {#if q.trim()}
          {#if !found.length}<p class="empty">No cards match that search.</p>{/if}
          {#each found as r (r.e.plan.id + r.c.id)}
            <button type="button" class="btn lrow" onclick={() => nav.details(r.e.plan.id, r.c.id)}>
              <span class="ttl">{r.c.title}<small>{r.e.plan.title}</small></span>
            </button>
          {/each}
        {:else}
          <!-- (Over, and still open: whoever keeps each is asked to close it. Past events leave
               the list above, so this is where they are seen.) -->
          {#each toClose as e (e.plan.id)}
            <div class="hint closeit" data-testid="close-event">
              <span>
                <strong>{e.plan.title}</strong> has passed ({long(e.plan.date)}). Say what was learned, and mark it
                done.
              </span>
              <button type="button" class="btn sm" onclick={() => nav.details(e.plan.id, null)}>
                Close the event ›
              </button>
            </div>
          {/each}
          {#if !shown.length}
            <Empty icon="planner" title={canStart ? 'No events or projects yet' : 'No events or projects for you yet'}>
              {#if canStart}<p>Start one below.</p>{/if}
            </Empty>
          {/if}
          {#each shown as e (e.plan.id)}
            {@const k = `${e.plan.id}/`}
            {@const r = e.tree.total()}
            {@const st = planState(e.tree, today)}
            <div class="pc plan" class:isopen={open.has(k)} data-testid="plan-card">
              <div class="row">
                <button type="button" class="tog" aria-expanded={open.has(k)} onclick={() => nav.toggle(k)}>
                  <span class="ttl">
                    {e.plan.title}<small>
                      {e.plan.kind === 'project' ? 'Project' : 'Event'} · {long(e.plan.date)} · {r.done}/{r.total} done
                    </small>
                  </span>
                  {#if st && !open.has(k)}<span class="pill {st.tone}">{st.text}</span>{/if}
                  <span class="chev"></span>
                </button>
                {#if open.has(k)}
                  <button
                    type="button"
                    class="btn sm hd"
                    aria-label="Details for {e.plan.title}"
                    onclick={() => nav.details(e.plan.id, null)}
                  >
                    Details ›
                  </button>
                {/if}
              </div>
              {#if open.has(k)}
                <div class="kids">
                  {#if !data.loaded[e.plan.id] && !e.tree.cards.length}<Loading label="Opening…" />{/if}
                  {#each e.tree.kids('') as id (id)}
                    <CardRow {data} plan={e.plan} tree={e.tree} access={e.access} {id} {nav} />
                  {/each}
                </div>
                <div class="under">
                  <div class="links">
                    {#if e.access.edit}
                      <AddCard
                        key="top-{e.plan.id}"
                        into={e.plan.title}
                        defType="general"
                        roll={data.roll}
                        onadd={(t, ty, pid) => addTop(e, t, ty, pid)}
                      />
                    {/if}
                  </div>
                </div>
              {/if}
            </div>
          {/each}

          {#if !proj && past.length}
            <button type="button" class="btn sm" onclick={() => (showPast = !showPast)} aria-expanded={showPast}>
              {showPast ? 'Hide' : 'Show'} past events and projects ({past.length})
            </button>
            {#if showPast}
              {#each past as e (e.plan.id)}
                <button type="button" class="btn lrow" onclick={() => (proj = e.plan.id)}>
                  <span class="ttl">{e.plan.title}<small>{long(e.plan.date)}</small></span>
                </button>
              {/each}
            {/if}
          {/if}

          {#if canStart && !proj}
            {#if !starting}
              <button type="button" class="btn dashed" onclick={startNew}>+ New event or project</button>
            {:else}
              <form class="pbox" onsubmit={start} data-testid="start-plan">
                <h3 class="ph">New event or project</h3>
                <div class="grid">
                  <div class="fld">
                    <label for="np-kind">Event or project</label>
                    <select id="np-kind" bind:value={f.kind} disabled={!elder}>
                      {#if elder}<option value="event">An event</option>{/if}
                      <option value="project">A project</option>
                    </select>
                  </div>
                  <div class="fld">
                    <label for="np-title">Name</label>
                    <input
                      id="np-title"
                      type="text"
                      bind:value={f.title}
                      maxlength="120"
                      placeholder="Crossover night"
                    />
                  </div>
                  <div class="fld">
                    <label for="np-date">{f.kind === 'project' ? 'Target date (optional)' : 'Date'}</label>
                    <input id="np-date" type="date" bind:value={f.date} />
                  </div>
                  <div class="fld">
                    <label for="np-venue">Venue</label>
                    <input
                      id="np-venue"
                      type="text"
                      bind:value={f.location}
                      maxlength="120"
                      placeholder="Church hall"
                    />
                  </div>
                  <div class="fld">
                    <label for="np-lead">Led by</label>
                    <NamePick
                      id="np-lead"
                      roll={data.roll}
                      value={f.lead}
                      placeholder="You, unless you choose someone"
                      onpick={(n, pid) => {
                        f.lead = n;
                        f.leadId = pid;
                        if (n && !pid)
                          error = `${n} is not on the roll: choose someone on it, or leave it for yourself`;
                        else error = '';
                      }}
                    />
                  </div>
                </div>
                {#if error}<p class="err" role="alert">{error}</p>{/if}
                <div class="addrow">
                  <button class="btn btn-primary sm">Start it</button>
                  <button type="button" class="btn sm" onclick={() => (starting = false)}>Cancel</button>
                </div>
              </form>
            {/if}
          {/if}
        {/if}
      </div>
      {#if beside}
        <aside class="right" aria-label="Details">{@render detail()}</aside>
      {/if}
    </div>
  {/if}
</section>
