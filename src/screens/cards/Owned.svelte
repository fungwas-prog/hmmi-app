<script lang="ts">
  /** Before something is hired or bought: what the church already owns that is like it (the Deacons' list). */
  import { ownedLike } from '../../../shared/assets';
  import type { Card } from '../../../shared/cards';
  import type { CardsData } from '../../lib/data/cards.svelte';

  let { data, card }: { data: CardsData; card: Card } = $props();
  const asks = $derived(!card.done && (card.type === 'hire' || card.type === 'purchase'));
  $effect(() => {
    if (asks) data.wantAssets();
  });
  const have = $derived(asks ? ownedLike(card.title, data.assets) : []);
</script>

{#if have.length}
  <div class="hint owned" data-testid="owned">
    <b>The church already has:</b>
    {have
      .map(
        (a) =>
          `${a.qty > 1 ? `${a.qty} × ` : ''}${a.name} (${a.condition.toLowerCase()}${a.location ? `, ${a.location}` : ''})`,
      )
      .join('; ')}. From the Deacons’ list: check before paying for more.
  </div>
{/if}
