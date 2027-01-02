<script lang="ts">
  /** A card's tags: what is missing (yellow), what is owed or declined (red), or Ready (green). */
  import { churchDate } from '../../../shared/attendance';
  import { CARD_TYPES, dueSoon, kwachaShort, overdueSince, type Card, type Tree } from '../../../shared/cards';

  let {
    tree,
    card,
    full = false,
    onblockers,
  }: { tree: Tree; card: Card; full?: boolean; onblockers?: () => void } = $props();

  const own = $derived(tree.blockers(card));
  const r = $derived(tree.roll(card.id));
  const hasKids = $derived(tree.kids(card.id).length > 0);
  const shown = $derived(full ? own : own.slice(0, 2));
  const inside = $derived(tree.walk(card.id).filter((k) => tree.blockers(tree.byId.get(k)!).length).length);
  const below = $derived(`${inside} to sort out inside`);
  const late = $derived(!!overdueSince(card, tree, churchDate(Date.now())));
  const soon = $derived(late ? '' : dueSoon(card, tree, churchDate(Date.now())));
  const ready = $derived(
    !late &&
      !card.done &&
      !own.length &&
      !r.below &&
      r.bal <= 0 &&
      (CARD_TYPES[card.type].fields.some((f) => f.req) || hasKids),
  );
</script>

{#if late}<span class="pill bad">Overdue</span>{/if}
{#if soon}<span class="pill warn">{soon}</span>{/if}
{#each shown as b, bi (bi)}<span class="pill {/eclined$|^Stuck$/.test(b) ? 'bad' : 'warn'}">{b}</span>{/each}
{#if !full && own.length > 2}<span class="pill warn">+{own.length - 2} more</span>{/if}
{#if r.below}
  {#if onblockers}
    <button
      type="button"
      class="pill"
      aria-label="{below} {card.title}"
      onclick={(e) => {
        e.stopPropagation();
        onblockers();
      }}
    >
      {below} ›
    </button>
  {:else}<span class="pill">{below}</span>{/if}
{/if}
{#if r.bal > 0}<span class="pill bad">Balance {kwachaShort(r.bal)}</span>{/if}
{#if ready}<span class="pill ok">Ready</span>{/if}
{#if card.done && hasKids}<span class="pill ok">Done</span>{/if}
