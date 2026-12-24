<script lang="ts">
  /** What I have promised to give, and what has come in: shown to me alone (kept by the server). */
  import { doc, onSnapshot } from 'firebase/firestore';
  import { kwacha } from '../../../shared/finance';
  import Icon from '../../lib/Icon.svelte';
  import { getDb } from '../../lib/firebase';

  let { personId }: { personId: string } = $props();
  type Line = { fund: string; amount: number; given: number };
  let lines = $state<Line[]>([]);
  // (Bound to the person shown, and let go when the page is left, even if left before it had opened.)
  $effect(() => {
    const id = personId;
    let gone = false;
    let stop: (() => void) | undefined;
    lines = [];
    if (!id) return;
    void getDb().then((db) => {
      if (gone) return;
      stop = onSnapshot(
        doc(db, 'myPledges', id),
        (d) => {
          const list = d.get('pledges') as Line[] | undefined;
          lines = Array.isArray(list) ? list.filter((l) => l && l.amount > 0) : [];
        },
        () => {},
      );
    });
    return () => {
      gone = true;
      stop?.();
    };
  });
</script>

{#if lines.length}
  <section class="panel" aria-labelledby="mp" data-testid="my-pledge">
    <h3 id="mp"><Icon name="finance" size={20} /> Your pledge</h3>
    {#each lines as l, i (i)}
      {@const left = Math.max(0, l.amount - l.given)}
      <div class="line">
        <b>{l.fund}</b>
        <span>
          {kwacha(l.amount)} promised · {kwacha(l.given)} received{left
            ? ` · ${kwacha(left)} to go`
            : ' · complete, thank you'}
        </span>
        <span class="bar" aria-hidden="true">
          <span style="width:{Math.min(100, (l.given / l.amount) * 100)}%"></span>
        </span>
      </div>
    {/each}
    <p class="muted">Only you can see this. Received means confirmed by the Treasury.</p>
  </section>
{/if}

<style>
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius-lg);
    padding: 0.85rem 1.1rem;
    box-shadow: var(--shadow-sm);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0 0 0.4rem;
  }
  .line {
    display: grid;
    gap: 0.2rem;
    margin-bottom: 0.5rem;
  }
  .bar {
    height: 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--c-muted) 18%, var(--c-surface));
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--c-ok);
  }
  .muted {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
</style>
