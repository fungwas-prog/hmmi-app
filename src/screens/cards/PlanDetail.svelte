<script lang="ts">
  /** The event or project itself: its name, date, venue and theme, its team, and its cards. */
  import AddCard from './AddCard.svelte';
  import TeamSheet from '../planner/TeamSheet.svelte';
  import { CARD_TYPES, kwachaShort, namesOn, stateOf, type Tree } from '../../../shared/cards';
  import { churchDate } from '../../../shared/attendance';
  import type { PlanDoc } from '../../../shared/planner';
  import type { Access, CardsData } from '../../lib/data/cards.svelte';
  import type { Nav } from './nav';

  let {
    data,
    plan,
    tree,
    access,
    nav,
    onback,
  }: { data: CardsData; plan: PlanDoc; tree: Tree; access: Access; nav: Nav; onback: () => void } = $props();

  const ro = $derived(!access.details);
  const ks = $derived(tree.kids(''));
  const t = $derived(tree.total());
  const toSort = $derived(tree.walk().filter((k) => tree.blockers(tree.byId.get(k)!).length).length);
  const today = churchDate(Date.now());
  let team = $state(false);
  // People on cards who are not on the event yet: they cannot open it in the app.
  const outside = $derived([
    ...new Set(
      tree.cards
        .flatMap((c) => namesOn(c).map((x) => x.personId))
        .filter((x): x is string => !!x && !(x in plan.members)),
    ),
  ]);
  const lead = $derived(Object.values(plan.members).find((m) => m.rights.includes('lead'))?.name ?? '');
  const STATUS: [string, string][] = [
    ['planning', 'Planning'],
    ['ready', 'Ready'],
    ['done', 'Done'],
    ['cancelled', 'Cancelled'],
  ];
  function set(change: Partial<PlanDoc>) {
    void data.savePlan(plan, change);
  }
</script>

<button type="button" class="btn sm" onclick={onback}>← Back to planner</button>
<div class="page" data-testid="plan-page">
  {#if !ro}<p class="saves">Changes are saved as you make them.</p>{/if}
  <input
    class="titlein"
    type="text"
    value={plan.title}
    aria-label="Name of the {plan.kind}"
    disabled={ro}
    maxlength="120"
    onchange={(e) => {
      const v = e.currentTarget.value.trim();
      if (v) set({ title: v });
    }}
  />
  <p class="muted">
    {plan.kind === 'project' ? 'Project' : 'Event'}{lead ? ` · led by ${lead}` : ''}{plan.open
      ? ' · open to the church'
      : ' · the team and Elders only'}
  </p>
  <div class="grid two" style="margin-top:0.7rem">
    <div class="fld">
      <label for="pl-date">{plan.kind === 'project' ? 'Target date' : 'Date'}</label>
      <input
        id="pl-date"
        type="date"
        value={plan.date}
        disabled={ro}
        onchange={(e) => {
          const v = e.currentTarget.value;
          if (v || plan.kind === 'project') set({ date: v });
        }}
      />
    </div>
    {#if plan.kind === 'event'}
      <div class="fld">
        <label for="pl-start">Starts</label>
        <input
          id="pl-start"
          type="time"
          value={plan.startTime ?? ''}
          disabled={ro}
          onchange={(e) => set({ startTime: e.currentTarget.value || null })}
        />
      </div>
      <div class="fld">
        <label for="pl-end">Ends</label>
        <input
          id="pl-end"
          type="time"
          value={plan.endTime ?? ''}
          disabled={ro}
          onchange={(e) => set({ endTime: e.currentTarget.value || null })}
        />
      </div>
    {/if}
    <div class="fld">
      <label for="pl-venue">Venue</label>
      <input
        id="pl-venue"
        type="text"
        placeholder="Church hall"
        value={plan.location ?? ''}
        disabled={ro}
        maxlength="120"
        onchange={(e) => set({ location: e.currentTarget.value.trim() || null })}
      />
    </div>
    <div class="fld">
      <label for="pl-status">Status</label>
      <select id="pl-status" value={plan.status} disabled={ro} onchange={(e) => set({ status: e.currentTarget.value })}>
        {#each STATUS as [k, l] (k)}<option value={k}>{l}</option>{/each}
      </select>
    </div>
  </div>
  <p class="muted" style="margin:0.4rem 0 0;font-size:var(--text-sm)">
    Done and Cancelled move it under “Show past events and projects” at the foot of the Planner.
  </p>
  <div class="fld" style="margin-top:0.7rem">
    <label for="pl-theme">Theme or scripture</label>
    <input
      id="pl-theme"
      type="text"
      placeholder="Watch and pray"
      value={plan.description ?? ''}
      disabled={ro}
      maxlength="300"
      onchange={(e) => set({ description: e.currentTarget.value.trim() || null })}
    />
  </div>

  {#if access.money}
    <div class="sum">
      <div><span>Committed</span><b>{kwachaShort(t.cost)}</b></div>
      <div><span>Paid</span><b>{kwachaShort(t.paid)}</b></div>
      <div><span>Balance</span><b>{kwachaShort(t.bal)}</b></div>
      <div><span>Still to sort out</span><b>{toSort} {toSort === 1 ? 'card' : 'cards'}</b></div>
    </div>
  {/if}

  <h3>Team and access</h3>
  <p class="muted">
    The team lead and Elders change everything. Each person on the team has a role and what they may change; anyone
    named on a card can tick it off and confirm.
  </p>
  <button type="button" class="btn sm" onclick={() => (team = true)}>
    {access.team ? 'Team and who sees it…' : 'See the team…'}
  </button>

  {#if access.team && outside.length}
    <div class="hint" data-testid="not-on-event">
      {outside.length}
      {outside.length === 1 ? 'person is' : 'people are'} on cards here but can’t see them in the app yet:
      {outside
        .map((x) => data.nameOf(x))
        .filter(Boolean)
        .join(', ')}.
      <button type="button" class="btn sm" onclick={() => data.letSee(plan, outside)}>
        Let them see their own cards
      </button>
    </div>
  {/if}

  <h3>{ks.length ? 'Cards' : 'No cards yet'}</h3>
  {#each ks as k (k)}
    {@const x = tree.byId.get(k)!}
    {@const st = stateOf(x, tree, today)}
    <button type="button" class="btn lrow" onclick={() => nav.details(plan.id, k)}>
      <span class="ttl">{x.title}<small>{CARD_TYPES[x.type].label}</small></span>
      <span class="pill {st.tone}">{st.text}</span>
    </button>
  {/each}
  {#if access.edit}
    <AddCard
      key="plan-{plan.id}"
      defType="general"
      roll={data.roll}
      onadd={(title, type, pid) => void data.add(plan, null, title, type, pid ? { d: { personId: pid } } : {})}
    />
  {/if}
</div>

{#if team}
  <TeamSheet {plan} uid={data.uid} canTeam={access.team} onclose={() => (team = false)} />
{/if}
