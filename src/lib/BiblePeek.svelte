<script lang="ts">
  import Icon from './Icon.svelte';
  /**
   * A passage opened from a reading (a study, notes, a devotion…) in a panel over the
   * page, so the reader keeps their place: Close goes back to exactly where they were.
   * "Open in the Bible" is there for a longer read.
   */
  import Modal from './Modal.svelte';
  import { BOOKS, TRANSLATIONS, segments, versesLabel, type Ref, type Translation } from '../../shared/bible';

  let { at, onclose, onopen }: { at: Ref; onclose: () => void; onopen: (r: Ref) => void } = $props();

  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem('hmmi:bible') ?? '{}') as { tr?: Translation };
    } catch {
      return {};
    }
  })();
  let tr = $state<Translation>(saved.tr ?? 'KJV');
  // svelte-ignore state_referenced_locally
  let whole = $state(!at.verse);
  let chapter = $state<string[] | null>(null);
  let missing = $state(false);
  let copied = $state('');

  $effect(() => {
    const t = tr;
    chapter = null;
    missing = false;
    void import('./content/bible.svelte').then(async ({ bibleContent }) => {
      const book = await bibleContent.book(t, at.book);
      if (t !== tr) return;
      chapter = book?.c[at.chapter - 1] ?? null;
      missing = !chapter;
    });
  });

  const from = $derived(at.verse ?? 1);
  const to = $derived(at.to ?? at.verse ?? chapter?.length ?? 1);
  const inRange = (n: number) => !!at.verse && n >= from && n <= to;
  const shown = $derived((chapter ?? []).map((text, i) => ({ n: i + 1, text })).filter((v) => whole || inRange(v.n)));
  const title = $derived(
    at.verse
      ? versesLabel(
          at.book,
          at.chapter,
          Array.from({ length: to - from + 1 }, (_, i) => from + i),
        )
      : `${BOOKS[at.book - 1]} ${at.chapter}`,
  );
  const plain = (v: string) =>
    segments(v, undefined)
      .map((x) => x.text)
      .join('');

  async function copy() {
    const vs = shown.filter((v) => !at.verse || whole === false || inRange(v.n));
    const text = `${title} (${tr})\n${vs.map((v) => `${v.n} ${plain(v.text)}`).join(' ')}`;
    try {
      await navigator.clipboard.writeText(text);
      copied = 'Copied';
    } catch {
      copied = 'Could not copy';
    }
  }
</script>

<Modal title="{title} · {tr}" {onclose}>
  <div class="peek" data-testid="bible-peek">
    <div class="bar">
      <select bind:value={tr} aria-label="Translation">
        {#each Object.keys(TRANSLATIONS) as k (k)}<option value={k}>{k}</option>{/each}
      </select>
      {#if at.verse}
        <button class="btn small" onclick={() => (whole = !whole)}>
          {whole ? 'Just these verses' : 'Whole chapter'}
        </button>
      {/if}
      <button class="btn small" onclick={copy}><Icon name="copy" size={18} /> Copy</button>
      {#if copied}<span role="status">{copied}</span>{/if}
    </div>
    {#if missing}
      <p class="muted">
        This book is not on the phone yet. Connect to the internet once, or save the Bible for offline.
      </p>
    {:else if !chapter}
      <p class="muted" aria-busy="true">Opening…</p>
    {:else}
      <div class="text" lang="en">
        {#each shown as v (v.n)}
          <p class:here={inRange(v.n) && whole}>
            <sup>{v.n}</sup>
            {#each segments(v.text, undefined) as s, j (j)}{#if s.italic}<em>{s.text}</em>{:else}{s.text}{/if}{/each}
          </p>
        {/each}
      </div>
    {/if}
    <div class="actions">
      <button class="btn" onclick={() => onopen(at)}>Open in the Bible</button>
      <button class="btn btn-primary" onclick={onclose}>Close</button>
    </div>
  </div>
</Modal>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
    margin-bottom: 0.5rem;
  }
  select {
    min-height: 40px;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    padding: 0 0.4rem;
  }
  .small {
    min-height: 40px;
    padding: 0 0.8rem;
  }
  .text {
    font-family: var(--font-hymn, Georgia, serif);
    font-size: 1.1rem;
    line-height: 1.6;
    max-height: 55vh;
    overflow-y: auto;
    padding: 0.25rem 0.5rem;
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .text p {
    margin: 0 0 0.4em;
    padding: 0.1em 0.3em;
    border-radius: 6px;
  }
  .text p.here {
    background: #fff3c4;
    color: #1b1f24;
  }
  sup {
    font-size: 0.6em;
    color: var(--c-muted);
    margin-right: 0.2em;
  }
  .muted {
    color: var(--c-muted);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
</style>
