<script lang="ts">
  /** Bible references as links that open the Bible at that passage. */
  import { readingRefs, type Ref } from '../../shared/bible';
  let { text, onbible }: { text: string; onbible: (r: Ref) => void } = $props();
</script>

{#each readingRefs(text) as r, i (i)}
  {#if r.ref}
    <button class="ref" onclick={() => onbible(r.ref!)} aria-label="Open {r.label} in the Bible">{r.label}</button>
  {:else}
    <span class="ref">{r.label}</span>
  {/if}
{/each}

<style>
  .ref {
    border: 0;
    background: none;
    padding: 0;
    margin-right: 0.6rem;
    font: inherit;
    font-weight: 700;
    color: var(--c-brand);
  }
  button.ref {
    text-decoration: underline;
    cursor: pointer;
  }
</style>
