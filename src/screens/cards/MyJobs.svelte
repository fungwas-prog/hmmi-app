<script lang="ts">
  /** One person's own cards, the soonest first, with large buttons: am I coming, is it done. */
  import Quick from './Quick.svelte';
  import { can } from './can';
  import { churchDate } from '../../../shared/attendance';
  import {
    attendOn,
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
  const done = $derived(rows.filter((r) => r.c.done));
  const role = (c: Card) => namesOn(c).find((x) => x.personId === data.me)!.role;

  /** A person's card is named after them: to them, it is what they are down for. */
  const nameOf = (r: (typeof rows)[number]) =>
    hasPeople(r.c.type) ? r.c.title : (r.e.tree.path(r.c.id).at(-1)?.title ?? role(r.c));

  /** What I answered about coming (null when this card does not ask me). */
  function mySay(c: Card): string | null {
    if (!hasPeople(c.type)) return String(c.d.confirmed ?? '');
    const p = attendOn(c) ? c.people.find((x) => x.personId === data.me) : undefined;
    return p ? p.confirmed : null;
  }
  function save(r: (typeof rows)[number], mut: (x: Card) => void) {
    const after: Card = { ...r.c, d: { ...r.c.d }, people: r.c.people.map((p) => ({ ...p })) };
    mut(after);
    void data.save(r.e.plan, r.c, after);
  }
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
      {:else if r.next && !r.c.done}<span class="pill">{longDate(r.next.date)}</span>{/if}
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
    {#if !r.c.done}
      <Quick {data} plan={r.e.plan} tree={r.e.tree} access={r.e.access} card={r.c} skipMe />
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
  </div>
{/snippet}

<h2 class="lhead">{todo.length ? `My jobs: ${todo.length}` : 'My jobs: nothing left to do'}</h2>
{#each todo as r (r.e.plan.id + r.c.id)}{@render job(r)}{/each}
{#if done.length}
  <details class="drawer">
    <summary>Done: {done.length}</summary>
    <div>
      {#each done as r (r.e.plan.id + r.c.id)}{@render job(r)}{/each}
    </div>
  </details>
{/if}
