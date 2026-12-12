<script lang="ts">
  import { onMount } from 'svelte';
  import { BOOK_TAG, type Entry } from '../../../shared/hymns';
  import type { Follow } from '../../lib/music/follow';

  let {
    entry,
    parts,
    follow = null,
    playing = false,
    onplay,
    onclose,
  }: {
    entry: Entry;
    parts: { label: string; lines: string[] }[];
    /** While the music plays, the slides follow it and the sung line lights up. */
    follow?: Follow | null;
    playing?: boolean;
    onplay?: () => void;
    onclose: () => void;
  } = $props();

  let i = $state(0);
  $effect(() => {
    if (follow) i = follow.stanza;
  });
  let el: HTMLDivElement;
  const go = (by: number) => (i = Math.min(parts.length - 1, Math.max(0, i + by)));

  onMount(() => {
    el.focus();
    el.requestFullscreen?.().catch(() => {});
    const keys = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) {
        go(1);
        e.preventDefault();
      }
      if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
        go(-1);
        e.preventDefault();
      }
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });
  function close() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    onclose();
  }
</script>

<div class="present" bind:this={el} tabindex="-1" role="dialog" aria-modal="true" aria-label="Presenting {entry.title}">
  <header>
    <span>{BOOK_TAG[entry.book]} {entry.num} · {entry.title}</span>
    <button onclick={close}>✕ Close</button>
  </header>
  <button class="slide" onclick={() => go(1)} aria-label="Next stanza">
    {#if parts[i]!.label === 'Refrain'}<em>Refrain</em>{:else}<small>{parts[i]!.label}</small>{/if}
    <span>
      {#each parts[i]!.lines as line, j (j)}<span class="ln" class:on={follow?.stanza === i && follow.line === j}>
          {line}
        </span><br />{/each}
    </span>
  </button>
  <footer>
    <button onclick={() => go(-1)} disabled={i === 0} aria-label="Previous stanza">‹</button>
    <span aria-live="polite">{i + 1} / {parts.length}</span>
    {#if onplay}<button class="play" onclick={onplay}>{playing ? '■ Stop' : '▶ Play'}</button>{/if}
    <button onclick={() => go(1)} disabled={i === parts.length - 1} aria-label="Next stanza">›</button>
  </footer>
</div>

<style>
  .present {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: grid;
    grid-template-rows: auto 1fr auto;
    background: #0d1b2a;
    color: #fff;
    outline: none;
  }
  header,
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.5rem 1rem;
    color: #c7dcf5;
  }
  header button,
  footer button {
    min-height: var(--tap);
    min-width: var(--tap);
    border: 1px solid #36506e;
    border-radius: var(--radius);
    background: transparent;
    color: #fff;
    font-size: var(--text-lg);
  }
  .slide {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 1rem;
    border: 0;
    background: none;
    color: #fff;
    font-family: var(--font-hymn);
    font-size: clamp(1.4rem, 4.5vw, 3.2rem);
    line-height: 1.4;
    text-align: center;
    padding: 1rem 2rem;
  }
  .slide small,
  .slide em {
    font-family: var(--font);
    font-size: 1rem;
    color: #c7dcf5;
  }
  .ln {
    opacity: 0.85;
    transition:
      opacity 0.2s,
      color 0.2s;
  }
  .ln.on {
    opacity: 1;
    color: #ffd166;
  }
  footer .play {
    padding: 0 1rem;
    font-size: var(--text-md, 1rem);
  }
</style>
