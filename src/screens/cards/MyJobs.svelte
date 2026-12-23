<script lang="ts">
  /** One person's own cards, the soonest first, with large buttons: am I coming, is it done. */
  import Quick from './Quick.svelte';
  import AddCard from './AddCard.svelte';
  import Checklist from './Checklist.svelte';
  import Away from './Away.svelte';
  import { can } from './can';
  import { addDays, churchDate } from '../../../shared/attendance';
  import {
    answerOf,
    bucketOf,
    dueSoon,
    listOf,
    num,
    placesLeft,
    takeOf,
    facts,
    hasPeople,
    liveDates,
    longDate,
    namesOn,
    overdueSince,
    type Card,
  } from '../../../shared/cards';
  import type { CardsData } from '../../lib/data/cards.svelte';
  import type { Entry, Nav } from './nav';

  let { data, entries, nav }: { data: CardsData; entries: Entry[]; nav: Nav } = $props();

  const today = churchDate(Date.now());
  const rows = $derived(
    entries
      .flatMap((e) =>
        e.tree
          .walk()
          .map((id) => e.tree.byId.get(id)!)
          .filter((c) => e.tree.perm(c.id).see && namesOn(c).some((x) => x.personId === data.me))
          .map((c) => {
            const late = overdueSince(c, e.tree, today);
            const next = liveDates(c, e.tree).find((x) => x.date >= today);
            return {
              e,
              c,
              late,
              next,
              at: late || next?.date || e.plan.date || '9',
              may: can(data, e.plan, e.tree, e.access, c),
            };
          }),
      )
      .sort((a, b) => a.at.localeCompare(b.at)),
  );
  const todo = $derived(rows.filter((r) => !r.c.done));
  // What needs me now comes first: overdue, today, this week, then the rest.
  const weekOn = addDays(today, 7);
  const WHEN = [
    ['overdue', 'Overdue'],
    ['today', 'Today'],
    ['week', 'This week'],
    ['later', 'Later'],
  ] as const;
  const groups = $derived(
    WHEN.map(([k, label]) => ({
      k,
      label,
      rows: todo.filter((r) => (r.at === '9' ? 'later' : bucketOf(r.at, today, weekOn)) === k),
    })).filter((g) => g.rows.length),
  );
  const done = $derived(rows.filter((r) => r.c.done));
  // Help wanted: cards that ask for more people, which I can see and am not on.
  const wanted = $derived(
    entries.flatMap((e) =>
      data
        .tree(e.plan)
        .cards.filter((c) => placesLeft(c) > 0 && !namesOn(c).some((x) => x.personId === data.me))
        .map((c) => ({ e, c, left: placesLeft(c) })),
    ),
  );
  let took = $state('');
  let sureLeave = $state('');
  const role = (c: Card) => namesOn(c).find((x) => x.personId === data.me)!.role;

  /** A person's card is named after them: to them, it is what they are down for. */
  const nameOf = (r: (typeof rows)[number]) =>
    hasPeople(r.c.type) ? r.c.title : (r.e.tree.path(r.c.id).at(-1)?.title ?? role(r.c));

  /** What I answered about coming (null when this card does not ask me). */
  const mySay = (c: Card) => answerOf(c, data.me);
  function save(r: (typeof rows)[number], mut: (x: Card) => void) {
    const after: Card = { ...r.c, d: { ...r.c.d }, people: r.c.people.map((p) => ({ ...p })) };
    mut(after);
    void data.save(r.e.plan, r.c, after);
  }
  // Asked to take a job on (not to be somewhere): yes or no, so a gap shows early.
  const taking = (r: (typeof rows)[number], v: string) =>
    save(r, (x) => (x.people.find((p) => p.personId === data.me)!.confirmed = v));
  // "I'm stuck": said on the card, with what is in the way, for whoever keeps the plan.
  const stuck = (r: (typeof rows)[number], on: boolean) =>
    save(r, (x) => {
      if (on) x.d.stuck = true;
      else {
        delete x.d.stuck;
        delete x.d.stuckNote;
      }
    });
  const coming = (r: (typeof rows)[number], v: string) =>
    save(r, (x) => {
      if (!hasPeople(x.type)) x.d.confirmed = v;
      else x.people.find((p) => p.personId === data.me)!.confirmed = v;
    });
</script>

{#snippet job(r: (typeof rows)[number])}
  {@const say = mySay(r.c)}
  <div class="myjob" class:isdone={r.c.done} data-testid="my-job">
    <div class="phead">
      <span class="ttl">
        {nameOf(r)}<small>
          {[
            r.e.plan.title,
            role(r.c),
            ...facts(r.c, r.e.tree, true).filter((f) => !f.startsWith('+') && f !== role(r.c)),
          ].join(' · ')}
        </small>
      </span>
      {#if r.late}<span class="pill bad">Overdue since {longDate(r.late)}</span>
      {:else if r.next && !r.c.done}
        {@const soon = dueSoon(r.c, r.e.tree, today)}
        <span class="pill" class:warn={!!soon}>{soon || longDate(r.next.date)}</span>
      {/if}
    </div>
    {#if !r.c.done && say !== null}
      <div class="big" role="group" aria-label="Will you be there? {nameOf(r)}">
        <span>
          {say === 'Yes'
            ? 'You said you will be there.'
            : say === 'No'
              ? 'You said you can’t come.'
              : 'Will you be there?'}
        </span>
        <button
          type="button"
          class="btn"
          class:btn-primary={say !== 'No'}
          aria-pressed={say === 'Yes'}
          onclick={() => coming(r, 'Yes')}
        >
          Yes, I’ll be there
        </button>
        <button type="button" class="btn" aria-pressed={say === 'No'} onclick={() => coming(r, 'No')}>
          No, I can’t
        </button>
      </div>
    {/if}
    {#if !r.c.done && takeOf(r.c, data.me) !== null && takeOf(r.c, data.me) !== 'Yes'}
      {@const took = takeOf(r.c, data.me)}
      <div class="big" role="group" aria-label="Can you take this on? {nameOf(r)}">
        <span>{took === 'No' ? 'You said you can’t take this on.' : 'Can you take this on?'}</span>
        <button type="button" class="btn" class:btn-primary={took !== 'No'} onclick={() => taking(r, 'Yes')}>
          Yes, I’ll do it
        </button>
        <button type="button" class="btn" aria-pressed={took === 'No'} onclick={() => taking(r, 'No')}>
          No, I can’t
        </button>
      </div>
    {/if}
    {#if !r.c.done}
      <Quick {data} plan={r.e.plan} tree={r.e.tree} access={r.e.access} card={r.c} skipMe />
    {/if}
    {#if !r.c.done && listOf(r.c).length}
      <Checklist {data} plan={r.e.plan} card={r.c} edit={r.may.edit} />
    {/if}
    {#if !r.c.done && r.c.d.stuck}
      <div class="stuckbox">
        <b>You said this is stuck.</b>
        <input
          type="text"
          value={String(r.c.d.stuckNote ?? '')}
          placeholder="What is in the way?"
          aria-label="What is in the way of {nameOf(r)}"
          maxlength="200"
          onchange={(e) => save(r, (x) => (x.d.stuckNote = e.currentTarget.value.trim()))}
        />
      </div>
    {/if}
    <div class="big">
      {#if r.may.tick && hasPeople(r.c.type) && !r.e.tree.kids(r.c.id).length}
        <button
          type="button"
          class="btn"
          class:done={r.c.done}
          aria-label="{r.c.done ? 'Not done after all' : 'Done'}: {r.c.title}"
          onclick={() => save(r, (x) => (x.done = !x.done))}
        >
          {r.c.done ? 'Not done after all' : '✓ Done'}
        </button>
      {/if}
      <button
        type="button"
        class="btn"
        aria-label="Details for {nameOf(r)}"
        onclick={() => nav.details(r.e.plan.id, r.c.id)}
      >
        Details ›
      </button>
    </div>
    <!-- Less often wanted: kept out of the way, so that Done and Details stand out. -->
    {#if !r.c.done && hasPeople(r.c.type) && (r.may.edit || num(r.c.d.need) > 0)}
      <details class="morejob" open={!!r.c.d.stuck}>
        <summary>More</summary>
        <div class="big">
          {#if r.may.edit}
            <button
              type="button"
              class="btn"
              aria-pressed={!!r.c.d.stuck}
              aria-label="{r.c.d.stuck ? 'Not stuck any more' : 'I’m stuck'}: {nameOf(r)}"
              onclick={() => stuck(r, !r.c.d.stuck)}
            >
              {r.c.d.stuck ? 'Not stuck any more' : 'I’m stuck'}
            </button>
          {/if}
          <!-- A place taken on a card that asks for people can be given back (not by its first person). -->
          {#if num(r.c.d.need) > 0 && r.c.people[0]?.personId !== data.me}
            {#if sureLeave === r.c.id}
              <button
                type="button"
                class="btn danger"
                onclick={() => {
                  sureLeave = '';
                  void data.leave(r.e.plan, r.c);
                }}
              >
                Sure? Give up my place
              </button>
            {:else}
              <button
                type="button"
                class="btn"
                aria-label="Give up my place: {nameOf(r)}"
                onclick={() => (sureLeave = r.c.id)}
              >
                Give up my place
              </button>
            {/if}
          {/if}
        </div>
      </details>
    {/if}
    <!-- Mine to flesh out: cards are added inside it from here. -->
    {#if !r.c.done && r.may.full && hasPeople(r.c.type)}
      <AddCard
        key="mine-{r.e.plan.id}-{r.c.id}"
        defType={r.c.type === 'program' || r.c.role === 'programme' ? 'program' : 'general'}
        into={r.c.title}
        roll={data.roll}
        onadd={(title, type, pid) => void data.add(r.e.plan, r.c.id, title, type, pid ? { d: { personId: pid } } : {})}
      />
      {#if r.e.tree.kids(r.c.id).length}
        <button type="button" class="btn sm btn-quiet" onclick={() => nav.details(r.e.plan.id, r.c.id)}>
          {r.e.tree.kids(r.c.id).length}
          {r.e.tree.kids(r.c.id).length === 1 ? 'card' : 'cards'} inside ›
        </button>
      {/if}
    {/if}
  </div>
{/snippet}

<h2 class="lhead">{todo.length ? `My jobs: ${todo.length}` : 'My jobs: nothing left to do'}</h2>
{#each groups as g (g.k)}
  {#if groups.length > 1 || g.k !== 'later'}
    <h3 class="when" class:bad={g.k === 'overdue'}>{g.label} <span>{g.rows.length}</span></h3>
  {/if}
  {#each g.rows as r (r.e.plan.id + r.c.id)}{@render job(r)}{/each}
{/each}
{#if wanted.length}
  <h2 class="lhead">Help wanted</h2>
  {#each wanted as w (w.e.plan.id + w.c.id)}
    <div class="myjob" data-testid="wanted">
      <div class="phead">
        <span class="ttl">
          {w.c.title}<small>
            {[w.e.plan.title, w.e.plan.date ? longDate(w.e.plan.date) : ''].filter(Boolean).join(' · ')}
          </small>
        </span>
        <span class="pill warn">{w.left} {w.left === 1 ? 'place' : 'places'} open</span>
      </div>
      <div class="big">
        <button
          type="button"
          class="btn btn-primary"
          aria-label="Take a place: {w.c.title}"
          onclick={() => {
            took = w.c.title;
            void data.take(w.e.plan, w.c);
          }}
        >
          Take a place
        </button>
      </div>
    </div>
  {/each}
{/if}
{#if took}<div class="hint ok" role="status">You are down for {took}. It is now among your jobs.</div>{/if}
{#if done.length}
  <details class="drawer">
    <summary>Done: {done.length}</summary>
    <div>
      {#each done as r (r.e.plan.id + r.c.id)}{@render job(r)}{/each}
    </div>
  </details>
{/if}
<Away {data} />
