<script lang="ts">
  import { onMount, type Snippet } from 'svelte';

  let { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } = $props();
  let dialog: HTMLDialogElement;
  // Each dialog names itself (dialogs can be stacked: a picker over a sheet).
  const id = $props.id();

  onMount(() => {
    dialog.showModal();
  });
</script>

<dialog bind:this={dialog} aria-labelledby="{id}-title" {onclose} oncancel={onclose}>
  <h2 id="{id}-title">{title}</h2>
  {@render children()}
</dialog>

<style>
  dialog {
    width: min(34rem, calc(100% - 1.5rem));
    max-height: calc(100dvh - 2rem);
    overflow-y: auto;
    /* Reserve the scrollbar's space, so content near the height limit does not flicker. */
    scrollbar-gutter: stable;
    overscroll-behavior: contain;
    border: 0;
    border-radius: var(--radius);
    padding: 1.25rem;
    background: var(--c-bg);
    color: var(--c-text);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  h2 {
    margin: 0 0 1rem;
    font-size: var(--text-lg);
  }
</style>
