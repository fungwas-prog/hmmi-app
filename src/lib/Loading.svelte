<script lang="ts">
  /** A screen or list that is still opening: grey rows where its lines will be. */
  let { label = 'Opening…', rows = 5 }: { label?: string; rows?: number } = $props();
</script>

<div class="loading" role="status" aria-busy="true">
  <span class="visually-hidden">{label}</span>
  {#each { length: rows }, i (i)}
    <div class="row" aria-hidden="true">
      <span class="skel dot"></span>
      <span class="lines">
        <span class="skel" style="width:{[52, 38, 60, 44, 56][i % 5]}%"></span>
        <span class="skel thin" style="width:{[30, 46, 26, 40, 34][i % 5]}%"></span>
      </span>
    </div>
  {/each}
</div>

<style>
  .loading {
    max-width: var(--measure-work);
    margin: 0 auto;
    border: 1px solid var(--c-border);
    border-radius: var(--radius-lg);
    background: var(--c-surface);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 60px;
    padding: 0.5rem 0.9rem;
  }
  .row + .row {
    border-top: 1px solid var(--c-border);
  }
  .dot {
    flex: none;
    min-width: 0;
    width: 38px;
    height: 38px;
    border-radius: 50%;
  }
  .lines {
    flex: 1;
    display: grid;
    gap: 0.4rem;
  }
  .lines .skel {
    display: block;
    height: 0.8rem;
  }
  .lines .thin {
    height: 0.6rem;
  }
</style>
