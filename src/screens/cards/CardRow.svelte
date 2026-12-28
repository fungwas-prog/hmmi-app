<script lang="ts">
  /**
   * One card in the list: a tick, its name, a line of facts and the one thing worth saying
   * about it. Tapped, a card with cards inside opens them; any other opens its quick answers.
   */
  import Self from './CardRow.svelte';
  import AddCard from './AddCard.svelte';
  import MoveCard from './MoveCard.svelte';
  import Quick from './Quick.svelte';
  import { can } from './can';
  import { churchDate } from '../../../shared/attendance';
  import { CARD_TYPES, facts, stateOf, waNumber, type Tree, type CardType } from '../../../shared/cards';
  import type { PlanDoc } from '../../../shared/planner';
  import type { Access, CardsData } from '../../lib/data/cards.svelte';
  import type { Nav } from './nav';

  let {
    data,
    plan,
    tree,
    access,
    id,
    nav,
  }: { data: CardsData; plan: PlanDoc; tree: Tree; access: Access; id: string; nav: Nav } = $props();

  const today = churchDate(Date.now());
  const c = $derived(tree.byId.get(id)!);
  const ks = $derived(tree.kids(id));
  const key = $derived(`${plan.id}/${id}`);
  const isOpen = $derived(nav.isOpen(key));
  const perm = $derived(tree.perm(id));
  const may = $derived(can(data, plan, tree, access, c));
  const state = $derived(stateOf(c, tree, today));
  const sub = $derived.by(() => {
    const fx = facts(c, tree, false);
    if (!ks.length) return fx.length ? fx.join(' · ') : CARD_TYPES[c.type].label;
    const r = tree.roll(id);
    return [`${r.done}/${r.total} done`, ...fx].join(' · ');
  });
  const phone = $derived(waNumber(String(c.d.phone ?? '') || data.phoneOf((c.d.personId as string) ?? null)));

  function tick() {
    void data.save(plan, c, { ...c, done: !c.done }, `${plan.title}: ${c.title} ${c.done ? 'not done' : 'done'}`);
  }
  function add(title: string, type: CardType, personId: string | null) {
    void data.add(plan, id, title, type, personId ? { d: { personId } } : {});
    if (!isOpen) nav.toggle(key);
  }
  // A programme item's "+" adds the item that comes next (after it), never one inside it:
  // items inside one another have no order of their own, and their times do not run on.
  const item = $derived(c.type === 'program');
  function addNext(title: string, type: CardType, personId: string | null) {
    void data.add(plan, c.parentId, title, type, personId ? { d: { personId } } : {}, c.id);
  }
</script>

{#if !perm.see}
  <!-- On the way to one's own cards: its name only. -->
  <div class="pc group" class:isopen={isOpen} data-testid="card-outline">
    <div class="row">
      <button type="button" class="tog" aria-expanded={isOpen} onclick={() => nav.toggle(key)}>
        <span class="ttl"><span class="tt">{c.title}</span><small>You only see your own cards here</small></span>
        <span class="chev"></span>
      </button>
    </div>
    {#if isOpen}
      <div class="kids">
        {#each ks as k (k)}
          <Self {data} {plan} {tree} {access} id={k} {nav} />
        {/each}
      </div>
    {/if}
  </div>
{:else}
  <div
    class="pc"
    class:group={ks.length > 0}
    class:isdone={c.done}
    class:isopen={isOpen}
    data-testid="card"
    data-card={id}
  >
    <div class="row">
      {#if !ks.length}
        <button
          type="button"
          class="tick"
          aria-pressed={c.done}
          aria-label="{c.done ? 'Mark not done' : 'Mark done'}: {c.title}"
          disabled={!may.tick}
          onclick={tick}
        >
          <span>✓</span>
        </button>
      {/if}
      <button type="button" class="tog" aria-expanded={isOpen} onclick={() => nav.toggle(key)}>
        <span class="ttl"><span class="tt">{c.title}</span><small class="one">{sub}</small></span>
        <!-- (An open group's cards each say what they are missing: the count is for when it is closed.) -->
        {#if !(isOpen && ks.length)}<span class="pill {state.tone}">{state.text}</span>{/if}
        <span class="chev"></span>
      </button>
      {#if isOpen && ks.length}
        <button
          type="button"
          class="btn sm hd"
          aria-label="Details for {c.title}"
          onclick={() => nav.details(plan.id, id)}
        >
          Details ›
        </button>
      {/if}
    </div>
    {#if isOpen}
      {#if ks.length}
        <div class="kids">
          {#each ks as k (k)}
            <Self {data} {plan} {tree} {access} id={k} {nav} />
          {/each}
        </div>
      {/if}
      <div class="under">
        <!-- (A card's own gaps, even with cards inside it.) -->
        <Quick {data} {plan} {tree} {access} card={c} />
        <div class="links">
          <!-- (A group's Details is in its heading; under its last card it would read as that card's.) -->
          {#if !ks.length}
            <button
              type="button"
              class="btn sm"
              aria-label="Details for {c.title}"
              onclick={() => nav.details(plan.id, id)}
            >
              Details ›
            </button>
          {/if}
          {#if access.edit}<MoveCard {data} {plan} {tree} card={c} {nav} />{/if}
          {#if phone}
            <a class="btn sm btn-quiet" href="tel:+{phone}">Call</a>
            <a class="btn sm btn-quiet" href="https://wa.me/{phone}" target="_blank" rel="noopener">WhatsApp</a>
          {/if}
          {#if may.full && item}
            <AddCard key={key.replace('/', '-')} defType="program" next roll={data.roll} onadd={addNext} />
          {:else if may.full && (ks.length || c.type === 'general')}
            <AddCard
              key={key.replace('/', '-')}
              defType={c.role === 'programme' ? 'program' : 'general'}
              into={c.title}
              roll={data.roll}
              onadd={add}
            />
          {/if}
        </div>
      </div>
    {/if}
  </div>
{/if}
