<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import { closed, opened } from './back';

  let {
    title,
    onclose,
    open,
    children,
  }: {
    title: string;
    onclose: () => void;
    /** Left out, it shows while it is on the page. Given, its content stays (a download under
     * way goes on) and it shows only while true. */
    open?: boolean;
    children: Snippet;
  } = $props();
  let dialog: HTMLDialogElement;
  // Each dialog names itself (dialogs can be stacked: a picker over a sheet).
  const id = $props.id();
  // A tap that starts on the backdrop closes; a drag out of a text field does not.
  let downOnBackdrop = false;

  // The phone's Back closes the dialog on top (see lib/back.ts).
  let step = 0;
  function shown() {
    dialog.showModal();
    step = opened(() => {
      step = 0;
      requestClose();
    });
  }
  function gone() {
    if (step) closed(step);
    step = 0;
  }
  onMount(() => {
    if (open === undefined) shown();
    return gone;
  });
  $effect(() => {
    if (open && !dialog.open) shown();
    else if (open === false && dialog.open) dialog.close();
  });

  // Escape, the × and the backdrop all close the dialog the same way, so onclose runs once.
  function requestClose() {
    if (dialog?.open) dialog.close();
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="{id}-title"
  onclose={() => {
    gone();
    onclose();
  }}
  onpointerdown={(e) => (downOnBackdrop = e.target === dialog)}
  onclick={(e) => {
    if (downOnBackdrop && e.target === dialog) requestClose();
    downOnBackdrop = false;
  }}
>
  <div class="sheet">
    <div class="head">
      <h2 id="{id}-title">{title}</h2>
      <button type="button" class="close" onclick={requestClose} aria-label="Close">
        <Icon name="close" size={20} />
      </button>
    </div>
    <div class="body">
      {@render children()}
    </div>
  </div>
</dialog>

<style>
  dialog {
    width: min(34rem, calc(100% - 1.5rem));
    max-height: calc(100dvh - 2rem);
    overflow-y: auto;
    /* Reserve the scrollbar's space, so content near the height limit does not flicker. */
    scrollbar-gutter: stable;
    overscroll-behavior: contain;
    border: 1px solid var(--c-border);
    border-radius: var(--radius-lg);
    padding: 0;
    background: var(--c-bg);
    color: var(--c-text);
    box-shadow: var(--shadow-md);
    animation: modal-in 0.16s ease-out;
  }
  dialog::backdrop {
    background: rgb(15 23 42 / 0.48);
    backdrop-filter: blur(2px);
    animation: fade-in 0.16s ease-out;
  }
  /* The title and × stay in reach while a long form scrolls. */
  .head {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.5rem 0.5rem 0.5rem 1.25rem;
    background: var(--c-bg);
    border-bottom: 1px solid var(--c-border);
  }
  h2 {
    margin: 0;
    font-size: var(--text-lg);
    line-height: 1.3;
    min-width: 0;
  }
  .close {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: 0;
    border-radius: var(--radius);
    color: var(--c-muted);
    transition:
      background-color 0.14s ease,
      color 0.14s ease;
  }
  @media (hover: hover) {
    .close:hover {
      background: var(--c-surface-hover);
      color: var(--c-text);
    }
  }
  .body {
    padding: 1rem 1.25rem 1.25rem;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }
  @keyframes modal-in {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.98);
    }
  }
  @keyframes sheet-in {
    from {
      opacity: 0.6;
      transform: translateY(28px);
    }
  }
  /* Phones: a sheet rising from the bottom edge, clear of the gesture bar. */
  @media (max-width: 600px) {
    dialog {
      width: 100%;
      max-width: 100%;
      max-height: 90dvh;
      margin: auto 0 0;
      border-width: 1px 0 0;
      border-radius: 18px 18px 0 0;
      animation: sheet-in 0.18s cubic-bezier(0.2, 0.9, 0.3, 1);
    }
    .body {
      padding-bottom: calc(1.25rem + env(safe-area-inset-bottom));
    }
  }
</style>
