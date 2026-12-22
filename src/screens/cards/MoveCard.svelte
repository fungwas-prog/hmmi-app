<script lang="ts">
  /** Moves a card: up or down among the cards beside it, or into another card with all it holds. */
  import { tick } from 'svelte';
  import { moveBlocked, moveTargets, type Card, type Tree } from '../../../shared/cards';
  import type { PlanDoc } from '../../../shared/planner';
  import type { CardsData } from '../../lib/data/cards.svelte';
  import type { Nav } from './nav';

  let { data, plan, tree, card, nav }: { data: CardsData; plan: PlanDoc; tree: Tree; card: Card; nav: Nav } = $props();

  let open = $state(false);
  let msg = $state('');
  const parent = $derived(card.parentId && tree.byId.has(card.parentId) ? card.parentId : null);
  const beside = $derived(tree.kidsRaw(parent ?? ''));
  const at = $derived(beside.indexOf(card.id));
  const targets = $derived(open ? moveTargets(tree, card.id) : []);

  async function step(by: 1 | -1, e: MouseEvent) {
    const btn = e.currentTarget as HTMLButtonElement;
    msg = '';
    const done = data.move(plan, card.id, parent, at + by);
    await tick();
    // The card has moved on the page: stay with it.
    btn.focus();
    btn.scrollIntoView({ block: 'nearest' });
    await done;
  }
  async function into(e: Event & { currentTarget: HTMLSelectElement }) {
    const v = e.currentTarget.value;
    e.currentTarget.value = '';
    if (!v) return;
    const to = v === 'top' ? null : v;
    msg = moveBlocked(tree, card.id, to);
    if (msg) return;
    const id = card.id;
    const done = data.move(plan, id, to, Infinity);
    msg = `Moved into ${to ? tree.byId.get(to)!.title : plan.title}.`;
    // Open the way to it, so that it is seen in its new place.
    for (const k of to ? [to, ...tree.path(to).map((c) => c.id)] : [])
      if (!nav.isOpen(`${plan.id}/${k}`)) nav.toggle(`${plan.id}/${k}`);
    await tick();
    document.querySelector(`[data-card="${id}"]`)?.scrollIntoView({ block: 'center' });
    await done;
  }
</script>

<button
  type="button"
  class="btn sm btn-quiet"
  title="Move this card, and everything in it"
  aria-expanded={open}
  aria-label="Move {card.title}"
  onclick={() => ((open = !open), (msg = ''))}
>
  Move
</button>
{#if open}
  <div class="move" role="group" aria-label="Move {card.title}">
    <button type="button" class="btn sm" disabled={at <= 0} onclick={(e) => step(-1, e)}>↑ Up</button>
    <button type="button" class="btn sm" disabled={at >= beside.length - 1} onclick={(e) => step(1, e)}>↓ Down</button>
    <select aria-label="Move into another card" onchange={into}>
      <option value="">Move into…</option>
      {#if parent}<option value="top">{plan.title} (top level)</option>{/if}
      {#each targets as t (t.card.id)}
        <option value={t.card.id} disabled={t.card.id === parent}>
          {'\u00a0\u00a0\u00a0'.repeat(t.depth + 1)}{t.card.title}{t.card.id === parent ? ' (it is here now)' : ''}
        </option>
      {/each}
    </select>
    {#if msg}<p role="status">{msg}</p>{/if}
  </div>
{/if}

<style>
  .move {
    display: flex;
    min-width: 0;
    max-width: 100%;
    flex: 1 1 100%;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .move select {
    flex: 1 1 11rem;
    width: auto;
    min-width: 0;
    max-width: 24rem;
  }
  @media (max-width: 600px) {
    .move select {
      flex: 1 1 100%;
      width: 100%;
      max-width: 100%;
    }
  }
  .move p {
    flex: 1 1 100%;
    margin: 0;
  }
</style>
