<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import HelpVideo from '../../lib/HelpVideo.svelte';
  /** The user guide: how to use each part of the app. This person's topics come first. */
  import { guideFor, type GuideTopic } from '../../../shared/guide';
  import type { Role } from '../../../shared/roles';

  let { roles }: { roles: Role[] } = $props();
  let q = $state('');
  let open = $state<string | null>(null);
  const found = $derived(guideFor(roles, q));
</script>

{#snippet topic(t: GuideTopic)}
  <article class="topic" data-testid="guide-topic">
    <button class="head" onclick={() => (open = open === t.id ? null : t.id)} aria-expanded={open === t.id || !!q}>
      <span class="icon"><Icon name={t.icon} size={22} /></span>
      <span class="title">{t.title}</span>
      <span class="chev" aria-hidden="true">▾</span>
    </button>
    {#if open === t.id || q}
      {#if t.video}<HelpVideo video={t.video} />{/if}
      <ol>
        {#each t.steps as s, i (i)}<li>{s}</li>{/each}
      </ol>
      {#each t.tips ?? [] as tip, i (i)}<p class="tip"><Icon name="tip" size={16} /> {tip}</p>{/each}
    {/if}
  </article>
{/snippet}

<section class="guide" aria-labelledby="guide-title">
  <h2 id="guide-title"><Icon name="guide" size={22} /> How to use the app</h2>
  <input
    type="search"
    bind:value={q}
    placeholder="Search the guide, e.g. receipt, family tree…"
    aria-label="Search the guide"
  />
  {#if !found.mine.length && !found.other.length}<p class="muted">Nothing found for “{q}”.</p>{/if}
  {#if found.mine.length}
    <h3>For you</h3>
    {#each found.mine as t (t.id)}{@render topic(t)}{/each}
  {/if}
  {#if found.other.length}
    <h3>For other roles</h3>
    {#each found.other as t (t.id)}{@render topic(t)}{/each}
  {/if}
  <p class="muted">Something not clear? Ask an Elder, or the church’s app administrator.</p>
</section>

<style>
  .guide {
    max-width: var(--measure-read);
    margin: 0 auto;
    display: grid;
    gap: 0.5rem;
  }
  h2 {
    margin: 0;
    font-size: var(--text-xl);
  }
  h3 {
    margin: 0.6rem 0 0;
    font-size: var(--text-sm);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--c-muted);
  }
  input {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .topic {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .head {
    width: 100%;
    display: flex;
    gap: 0.7rem;
    align-items: center;
    min-height: 3.2rem;
    padding: 0.4rem 1rem;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .icon {
    font-size: 1.5rem;
  }
  .title {
    flex: 1;
    font-weight: 700;
  }
  .chev {
    color: var(--c-muted);
    transition: transform 0.15s;
  }
  [aria-expanded='true'] .chev {
    transform: rotate(180deg);
  }
  ol {
    margin: 0;
    padding: 0 1rem 0.6rem 2.6rem;
    display: grid;
    gap: 0.4rem;
    line-height: 1.5;
  }
  .tip {
    margin: 0 1rem 0.6rem;
    padding: 0.4rem 0.7rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
</style>
