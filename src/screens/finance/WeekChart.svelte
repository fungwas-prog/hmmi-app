<script lang="ts">
  /**
   * Money in, week by week: thin columns from one baseline. Pointing at (or tapping, or
   * tabbing to) a column says its week and amount; the same figures are a list for screen readers.
   */
  import { kwacha } from '../../../shared/finance';

  let { weeks }: { weeks: { label: string; amount: number }[] } = $props();
  const max = $derived(Math.max(1, ...weeks.map((w) => w.amount)));
  // Says the latest week until another is pointed at.
  let sel = $state<number | null>(null);
  const at = $derived(sel ?? weeks.length - 1);
</script>

<figure class="chart">
  <figcaption>
    <span class="t">Money in, last {weeks.length} weeks</span>
    <span class="say" aria-live="polite">
      <b>{kwacha(weeks[at]?.amount ?? 0)}</b> · week of {weeks[at]?.label}
    </span>
  </figcaption>
  <div class="plot" role="group" aria-label="Confirmed money in by week">
    {#each weeks as w, i (w.label)}
      <button
        type="button"
        class="col"
        class:on={i === at}
        aria-label="Week of {w.label}: {kwacha(w.amount)}"
        onpointerenter={() => (sel = i)}
        onpointerleave={() => (sel = null)}
        onfocus={() => (sel = i)}
        onblur={() => (sel = null)}
        onclick={() => (sel = i)}
      >
        <span class="bar" style="height:{w.amount > 0 ? Math.max(3, (w.amount / max) * 100) : 0}%"></span>
        <span class="x" aria-hidden="true">{w.label}</span>
      </button>
    {/each}
  </div>
  <p class="note">Confirmed receipts and collections. Tap a column for its week.</p>
</figure>

<style>
  .chart {
    margin: 0;
    padding: 0.7rem 0.9rem;
    border: 1px solid var(--c-border);
    border-radius: 0.75rem;
    background: var(--c-surface);
  }
  figcaption {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.25rem 1rem;
  }
  .t {
    font-weight: 700;
  }
  .say {
    color: var(--c-muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .say b {
    color: var(--c-text);
  }
  .plot {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    height: 9rem;
    margin-top: 0.5rem;
  }
  .col {
    position: relative;
    display: grid;
    grid-template-rows: 1fr auto;
    justify-items: center;
    align-items: end;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    cursor: default;
  }
  /* The baseline all columns stand on. */
  .col::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: 1.45rem;
    border-top: 1px solid var(--c-border);
  }
  .bar {
    width: min(24px, 60%);
    border-radius: 4px 4px 0 0;
    background: color-mix(in srgb, var(--c-brand) 55%, var(--c-surface));
    transition: background-color 0.12s ease;
  }
  .col.on .bar {
    background: var(--c-brand);
  }
  .x {
    height: 1.45rem;
    line-height: 1.45rem;
    font-size: 0.7rem;
    white-space: nowrap;
    color: var(--c-muted);
  }
  .col.on .x {
    color: var(--c-text);
    font-weight: 600;
  }
  .note {
    margin: 0.2rem 0 0;
    font-size: 0.75rem;
    color: var(--c-muted);
  }
</style>
