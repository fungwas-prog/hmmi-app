<script lang="ts">
  /** The event or project itself: its name, date, venue and theme, its team, and its cards. */
  import { isActivePlan } from '../../../shared/planner';
  import AddCard from './AddCard.svelte';
  import TeamSheet from '../planner/TeamSheet.svelte';
  import { CARD_TYPES, kwachaShort, namesOn, stateOf, type Card, type Tree } from '../../../shared/cards';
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
  // People on cards who have said they are away on the day.
  const awayNames = $derived([
    ...new Set(
      tree.cards
        .filter((c) => !c.done)
        .flatMap((c) => namesOn(c))
        .filter((x) => data.awayOn(x.personId, plan.date))
        .map((x) => x.name),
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

  // After the event: three short answers, kept on a card of their own (and carried into a copy).
  const REVIEW = [
    ['worked', 'What worked well?'],
    ['didnt', 'What did not work?'],
    ['change', 'What should we do differently next time?'],
  ] as const;
  const lastTime = $derived(tree.cards.find((c) => c.d.review && c.d.last));
  const review = $derived(tree.cards.find((c) => c.d.review && !c.d.last));
  const past = $derived(plan.status === 'done' || (!!plan.date && plan.date < today));
  // Over, and still open: whoever keeps it is asked to close it.
  const toClose = $derived(
    plan.kind === 'event' && access.edit && !isActivePlan(plan, today) && !['done', 'cancelled'].includes(plan.status),
  );
  function learn(k: string, v: string) {
    const text = v.trim().slice(0, 500);
    if (!review) {
      if (text)
        void data.add(plan, null, 'Review: what we learned', 'general', { done: true, d: { review: true, [k]: text } });
      return;
    }
    const after: Card = { ...review, d: { ...review.d }, people: [] };
    if (text) after.d[k] = text;
    else delete after.d[k];
    void data.save(plan, review, after);
  }

  // The same again for a new date.
  let copyName = $state('');
  let copyDate = $state('');
  let copying = $state(false);
  let copied = $state('');
  async function copy() {
    if (!copyName.trim()) return;
    copying = true;
    await data.copyPlan(plan, tree, { title: copyName, date: copyDate });
    copying = false;
    copied = copyName.trim();
    copyName = copyDate = '';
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
  {#if toClose}
    <div class="hint closebox" data-testid="close-box">
      <strong>This event has passed: close it.</strong>
      <ol>
        <li>
          {review ? '✓ What was learned is written (below).' : 'Write what was learned, in the three boxes below.'}
        </li>
        <li>If it will be held again, copy it for the new date (below): what was learned goes with it.</li>
        <li>Mark it done. It moves under “Show past events and projects”, and its papers are kept in the Library.</li>
      </ol>
      <button type="button" class="btn btn-primary sm" onclick={() => set({ status: 'done' })}>
        Mark the event done
      </button>
    </div>
  {/if}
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

  {#if awayNames.length}
    <div class="hint" data-testid="away-on-day">
      {awayNames.length === 1 ? `${awayNames[0]} has` : `${awayNames.length} people have`} said they are away on the day{awayNames.length >
      1
        ? `: ${awayNames.join(', ')}`
        : ''}. Their jobs need someone else.
    </div>
  {/if}
  {#if lastTime}
    <div class="learned" data-testid="last-time">
      <b>What we learned last time</b>
      {#each REVIEW as [k, q] (k)}
        {#if lastTime.d[k]}<p><span>{q}</span> {lastTime.d[k]}</p>{/if}
      {/each}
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

  {#if access.edit}
    <details class="drawer" open={past && !review}>
      <summary>After the {plan.kind}: what did we learn?{review ? ' · written' : ''}</summary>
      <div class="rev">
        <p class="muted">
          Three short answers, best within a day or two. They are shown again when this is copied for next time.
        </p>
        {#each REVIEW as [k, q] (k)}
          <label>
            {q}
            <textarea
              rows="2"
              maxlength="500"
              value={String(review?.d[k] ?? '')}
              onchange={(e) => learn(k, e.currentTarget.value)}></textarea>
          </label>
        {/each}
      </div>
    </details>
  {/if}
  {#if data.elder}
    <details class="drawer">
      <summary>Use this again: copy it for a new date</summary>
      <div class="rev">
        <p class="muted">
          Makes a new {plan.kind} with the same cards, people and team. Nothing is ticked, confirmed or paid in the copy,
          and its dates move with the new date.
        </p>
        <label>
          Name of the new {plan.kind}
          <input type="text" bind:value={copyName} maxlength="120" placeholder={plan.title} />
        </label>
        <label>Its date <input type="date" bind:value={copyDate} /></label>
        <button type="button" class="btn btn-primary sm" disabled={copying || !copyName.trim()} onclick={copy}>
          {copying ? 'Copying…' : `Copy as a new ${plan.kind}`}
        </button>
        {#if copied}
          <div class="hint ok" role="status">“{copied}” is now in the Planner. Go back to the Planner to open it.</div>
        {/if}
      </div>
    </details>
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
