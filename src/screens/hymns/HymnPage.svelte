<script lang="ts">
  import { immerse, readingMode } from '../../lib/reading.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { onMount } from 'svelte';
  import { BOOK_TAG, stanzas, type Entry } from '../../../shared/hymns';
  import type { HymnPrefs } from '../../lib/content/prefs.svelte';
  import Present from './Present.svelte';
  import Player from './Player.svelte';
  import type { Follow } from '../../lib/music/follow';
  import type { HymnTimings } from '../../lib/content/timings.svelte';
  import type { DjControl } from './dj';

  let {
    entry,
    prefs,
    byKey,
    onback,
    onprev,
    onnext,
    onopen,
    timings = null,
    elder = false,
    dj = null,
    autoplay = $bindable(false),
  }: {
    dj?: DjControl | null;
    autoplay?: boolean;
    timings?: HymnTimings | null;
    elder?: boolean;
    entry: Entry;
    prefs: HymnPrefs;
    byKey: Map<string, Entry>;
    onback: () => void;
    onprev: () => void;
    onnext: () => void;
    onopen: (e: Entry) => void;
  } = $props();

  const parts = $derived(stanzas(entry, prefs.repeat));
  const fav = $derived(prefs.isFavourite(entry.key));
  let presenting = $state(false);
  // The line being sung while the music plays, lit up and kept in view.
  let now = $state<Follow | null>(null);
  let playing = $state(false);
  let player = $state<ReturnType<typeof Player>>();
  let textEl = $state<HTMLDivElement>();
  $effect(() => {
    if (!now || presenting || !textEl) return;
    const line = textEl.querySelectorAll('.stanza')[now.stanza]?.querySelectorAll('.ln')[now.line];
    line?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  let toast = $state('');
  const h = $derived(entry.hymn);
  // An SDA hymn that is also in Christ in Song.
  const alsoIn = $derived(h.m ? (byKey.get(`1908:${h.m}`) ?? null) : null);
  const alsoInPew = $derived(alsoIn?.hymn.z ? byKey.get(`z:${alsoIn.hymn.z}`) : null);

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 2500);
  }
  async function favourite() {
    say((await prefs.toggleFavourite(entry.key)) ? 'Added to favourites' : 'Removed from favourites');
  }
  const asText = () =>
    `${entry.title} (${BOOK_TAG[entry.book]} ${entry.num})\n\n` +
    parts.map((p) => (p.label === 'Refrain' ? '  ' : `${p.label}. `) + p.lines.join('\n')).join('\n\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(asText());
      say('Copied');
    } catch {
      say('Could not copy');
    }
  }
  const shareUrl = $derived(`https://wa.me/?text=${encodeURIComponent(asText())}`);

  onMount(() => {
    const keys = (e: KeyboardEvent) => {
      if (presenting || (e.target as HTMLElement).closest('input, select, textarea')) return;
      if (e.key === 'ArrowLeft') onprev();
      if (e.key === 'ArrowRight') onnext();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });
</script>

<article class="hymn" style="--hy-size: {prefs.size}px" aria-labelledby="hymn-title">
  <div class="top">
    <button class="btn" onclick={onback}>‹ Hymns</button>
    <span class="grow"></span>
    <button class="btn" onclick={onprev} aria-label="Previous hymn">‹</button>
    <button class="btn" onclick={onnext} aria-label="Next hymn">›</button>
  </div>

  <h2 id="hymn-title">{entry.title}</h2>
  <p class="meta">{BOOK_TAG[entry.book]} · No. {entry.num}{h.k ? ` · ${h.k}` : ''}</p>

  <div class="tools">
    <button class="btn btn-quiet" onclick={() => prefs.setSize(prefs.size - 2)} aria-label="Smaller text">A−</button>
    <button class="btn btn-quiet" onclick={() => prefs.setSize(prefs.size + 2)} aria-label="Larger text">A+</button>
    <button class="btn btn-tonal" onclick={favourite} aria-pressed={fav}>
      {fav ? '★ Favourite' : '☆ Add to favourites'}
    </button>
    <button class="btn btn-quiet" aria-pressed={readingMode.on} onclick={readingMode.toggle}>
      Reading mode{readingMode.on ? ': on' : ''}
    </button>
    {#if parts.length}<button class="btn btn-quiet" onclick={() => (presenting = true)}>
        <Icon name="screen" size={18} /> Present
      </button>{/if}
    {#if parts.length}
      <a class="btn btn-quiet" href={shareUrl} target="_blank" rel="noopener"><Icon name="chat" size={18} /> Share</a>
      <button class="btn btn-quiet" onclick={copy}>Copy</button>
    {/if}
  </div>

  <Player
    bind:this={player}
    bind:playing
    {entry}
    {parts}
    {timings}
    {elder}
    {dj}
    bind:autoplay
    onfollow={(f) => (now = f)}
  />

  {#if h.cr}
    <p class="note">
      The words of this hymn are still under copyright, so they are not in the app. Please sing from the printed SDA
      Hymnal — it begins “{h.f}”.
    </p>
  {:else if parts.length === 0}
    <p class="note">The words of this hymn are not in the app yet — please use the printed hymn book.</p>
  {:else}
    {#if h.r?.length && entry.verses.length > 1}
      <label class="check">
        <input type="checkbox" checked={prefs.repeat} onchange={(e) => prefs.setRepeat(e.currentTarget.checked)} />
        Show the refrain after every verse
      </label>
    {/if}
    <div class="text" bind:this={textEl} use:immerse={true}>
      {#each parts as p, i (i)}
        <section
          class="stanza"
          class:refrain={p.label === 'Refrain' || p.label === 'Chorus 2'}
          class:sung={now?.stanza === i}
        >
          <span class="num" aria-hidden={p.label === 'Refrain'}>{p.label === 'Refrain' ? '' : p.label}</span>
          <p>
            {#each p.lines as line, j (j)}<span class="ln" class:on={now?.stanza === i && now.line === j}>
                {line}
              </span><br />{/each}
          </p>
        </section>
      {/each}
    </div>
  {/if}

  {#if h.a || h.c}
    <p class="credits">{[h.a && `Words: ${h.a}`, h.c && `Music: ${h.c}`].filter(Boolean).join(' · ')}</p>
  {/if}
  {#if alsoIn}
    <button class="link" onclick={() => onopen(alsoInPew ?? alsoIn)}>
      <Icon name="hymns" size={16} /> Also in Christ in Song No. {alsoInPew ? alsoInPew.num : alsoIn.num}
    </button>
  {/if}
</article>

{#if toast}<div class="toast" role="status">{toast}</div>{/if}
{#if presenting}
  <Present
    {entry}
    {parts}
    follow={now}
    {playing}
    onplay={player?.hasMusic() ? () => player?.toggle() : undefined}
    onclose={() => (presenting = false)}
  />
{/if}

<style>
  .hymn {
    max-width: var(--measure-read);
    margin: 0 auto 5rem;
  }
  .top,
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .grow {
    flex: 1;
  }
  h2 {
    margin: 1rem 0 0.25rem;
    font-size: var(--text-xl);
    color: var(--c-brand);
  }
  .meta {
    margin: 0 0 0.75rem;
    color: var(--c-muted);
  }
  /* One row of quiet tools: it scrolls sideways before it takes a second line from the words. */
  .tools {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    margin: 0 -0.25rem;
    padding: 0 0.25rem;
  }
  .tools .btn {
    flex: none;
    padding: 0 0.75rem;
    text-decoration: none;
    color: inherit;
  }
  .tools .btn[aria-pressed='true'] {
    color: var(--c-wait);
  }
  .text {
    font-family: var(--font-hymn);
    font-size: var(--hy-size);
    line-height: 1.55;
    margin-top: 1rem;
  }
  .stanza {
    display: grid;
    grid-template-columns: 2rem 1fr;
    margin-bottom: 1em;
  }
  .stanza p {
    margin: 0;
  }
  .stanza.sung {
    border-left: 3px solid var(--c-brand);
    margin-left: -3px;
  }
  .ln {
    border-radius: 4px;
    transition: background-color 0.2s;
  }
  .ln.on {
    background: color-mix(in srgb, var(--c-brand) 18%, transparent);
    color: var(--c-text);
    font-weight: 600;
  }
  .num {
    color: var(--c-muted);
    font-family: var(--font);
    font-size: var(--text-sm);
    padding-top: 0.3em;
  }
  .refrain p {
    font-style: italic;
    padding-left: 1.5rem;
  }
  .note {
    padding: 0.75rem 1rem;
    border-radius: var(--radius);
    background: var(--c-surface);
    border: 1px solid var(--c-border);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--tap);
    margin-top: 0.5rem;
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  .credits {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    font-weight: 600;
    padding: 0;
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 20;
    padding: 0.6rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
</style>
