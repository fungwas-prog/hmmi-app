<script lang="ts">
  import { here } from '../../lib/device';
  import Icon from '../../lib/Icon.svelte';
  import { onDestroy } from 'svelte';
  import { BOOK_TAG, FROM_PRINT, tunePath, type Entry } from '../../../shared/hymns';
  import { hymnsContent } from '../../lib/content/hymns.svelte';
  import type { PlayOptions, Player as SynthPlayer, Tune, Voice } from '../../lib/music/synth';
  import type { Follow, Segment, Shape } from '../../lib/music/follow';
  import type { HymnTimings } from '../../lib/content/timings.svelte';
  import { DJ_BOOKS, type DjControl } from './dj';
  import type { DjBook } from '../../../shared/dj';

  let {
    entry,
    parts,
    playing = $bindable(false),
    onfollow,
    timings = null,
    elder = false,
    dj = null,
    autoplay = $bindable(false),
  }: {
    entry: Entry;
    parts: { label: string; lines: string[] }[];
    playing?: boolean;
    onfollow: (f: Follow | null) => void;
    /** Elders' hand-set line timing, shared with everyone. */
    timings?: HymnTimings | null;
    /** Elders can tap along to set the timing. */
    elder?: boolean;
    /** Auto DJ: hymn after hymn. */
    dj?: DjControl | null;
    /** Start playing as soon as this hymn opens (Auto DJ moved on to it). */
    autoplay?: boolean;
  } = $props();

  const KEY = 'hmmi:player';
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PlayOptions>;
    } catch {
      return {};
    }
  })();
  let voice = $state<Voice>(saved.voice ?? 'organ');
  let speed = $state(saved.speed ?? 100);
  let transpose = $state(saved.transpose ?? 0);
  let intro = $state(saved.intro ?? true);
  let verses = $state(1);
  let part = $state<string>('');
  let error = $state('');
  let open = $state(false);
  let synth: SynthPlayer | null = null;
  let ticker: ReturnType<typeof setInterval> | null = null;
  // What is playing, for following the words and for ✋ Set timing.
  type Cached = { times: number[]; nl: number; vi: number; ri: number };
  let now: {
    follow: typeof import('../../lib/music/follow');
    tune: Tune;
    sh: Shape;
    path: string;
    cache: Map<number, Cached>;
  } | null = null;
  let tap = $state<{ lines: string[]; k: number; idx: number[]; seg: number } | null>(null);
  let note = $state('');

  const path = $derived(hymnsContent.manifest ? tunePath(entry, hymnsContent.manifest.tunes) : null);
  const timed = $derived(!!(path && timings?.for(entry.hymn.n, path)));
  const source = $derived(
    path?.startsWith('tunes/elder')
      ? 'added by HMMI Elders'
      : path?.startsWith('tunes/sdah')
        ? 'SDA Hymnal accompaniment (Christ In Song app)'
        : path && FROM_PRINT.includes(Number(path.match(/cis\/(\d+)\.mid$/)?.[1]))
          ? 'the melody, set from the printed music in Christ in Song (1908)'
          : 'Christ In Song app',
  );

  // A new hymn: stop, and default the verses to how many it has.
  $effect(() => {
    verses = Math.max(1, Math.min(12, entry.verses.length || 1));
    stop();
  });

  // Load the player and this hymn's tune in the background as the hymn opens,
  // so Play starts at once.
  type Mods = [typeof import('../../lib/music/synth'), typeof import('../../lib/music/follow')];
  let mods: Mods | null = null;
  const loadMods = () =>
    Promise.all([import('../../lib/music/synth'), import('../../lib/music/follow')]).then((m) => (mods = m));
  let preloaded: { path: string; buf: Promise<ArrayBuffer | null> } | null = null;
  let loading = $state(false);
  $effect(() => {
    const p = path;
    if (!p) return;
    const t = setTimeout(() => {
      void loadMods().catch(() => {});
      preloaded = { path: p, buf: hymnsContent.tune(p) };
    }, 300);
    return () => clearTimeout(t);
  });

  function remember() {
    localStorage.setItem(KEY, JSON.stringify({ voice, speed, transpose, intro }));
  }

  async function play() {
    if (!path) return;
    error = '';
    note = '';
    // Wake the sound straight from the tap (phones only allow it then), before any waiting.
    if (mods) {
      synth ??= new mods[0].Player();
      try {
        synth.unlock();
      } catch {
        // Reported below when playing.
      }
    }
    loading = true;
    const buf = await (preloaded?.path === path ? preloaded.buf : hymnsContent.tune(path)).finally(
      () => (loading = false),
    );
    if (!buf) {
      error = navigator.onLine
        ? 'Could not download the music. Check the internet.'
        : `No internet, and this tune is not saved on ${here} yet. Tap “Save all tunes” next time you are online.`;
      return;
    }
    try {
      const [{ Player, readTune }, follow] = mods ?? (await loadMods());
      synth ??= new Player();
      const tune = readTune(buf);
      const numbered = entry.verses.filter((v) => v.n).length || entry.verses.length || 1;
      const v1 = entry.verses[0];
      const syl = v1 ? [...v1.l, ...(v1.r ?? entry.hymn.r ?? [])].reduce((a, l) => a + follow.syllables(l), 0) : 0;
      const sh = follow.shape(tune, numbered, syl);
      const segs = follow.plan(sh, verses, intro);
      synth.play(tune, segs, { voice, speed, transpose, verses, intro }, sh.one ? 0.4 : 0, finished);
      upNext = dj?.on ? dj.next(entry) : null;
      playing = true;
      now = { follow, tune, sh, path, cache: new Map() };
      let last = '';
      ticker = setInterval(() => {
        const at = synth?.where();
        if (!at) return;
        part = at.seg.kind === 'intro' ? '♪ Intro' : `♪ Verse ${at.seg.v + 1} of ${verses}`;
        const f = at.seg.kind === 'verse' && now ? place(at.index, at.seg, at.t) : null;
        const key = f ? `${f.stanza}:${f.line}` : '';
        if (key !== last) {
          last = key;
          onfollow(f);
        }
      }, 100);
    } catch (e) {
      error = (e as Error).message || 'This browser cannot play music';
    }
  }

  /** The stanza and line being sung at tune time t of a verse pass (Version 55's rules). */
  function place(index: number, seg: Segment, t: number): Follow | null {
    const { follow, tune, sh, path: tunePath, cache } = now!;
    let c = cache.get(index);
    if (!c) {
      const vIdx = parts.flatMap((p, i) => (p.label === 'Refrain' || p.label === 'Chorus 2' ? [] : [i]));
      if (!vIdx.length) return null;
      const vi = vIdx[Math.min(seg.v, vIdx.length - 1)]!;
      // The refrain sung after this verse: shown after it, or only once at the top.
      let ri = parts[vi + 1]?.label === 'Refrain' ? vi + 1 : -1;
      const own = entry.verses[Math.min(seg.v, entry.verses.length - 1)];
      const ref = ri >= 0 ? parts[ri]!.lines : (own?.r ?? entry.hymn.r ?? []);
      if (ri < 0 && ref.length) ri = parts.findIndex((p) => p.label === 'Refrain');
      const lines = [...parts[vi]!.lines, ...ref];
      const set = timings?.for(entry.hymn.n, tunePath);
      c = { times: follow.passLineTimes(tune, sh, seg, lines, set), nl: parts[vi]!.lines.length, vi, ri };
      cache.set(index, c);
    }
    const li = follow.lineAt(c.times, t);
    if (li < c.nl) return { stanza: c.vi, line: li };
    return c.ri >= 0 ? { stanza: c.ri, line: li - c.nl } : { stanza: c.vi, line: c.nl - 1 };
  }

  /** Whether this hymn has a tune (Present shows a Play button if so). */
  export function hasMusic() {
    return !!path;
  }

  /** Play or stop (also used by Present). */
  export function toggle() {
    if (playing) stopByHand();
    else void play();
  }

  /** ✋ Set timing: while verse 1 plays, tap as each new line begins. */
  function tapStart() {
    const v1 = entry.verses[0];
    if (!v1) return;
    tap = { lines: [...v1.l, ...(v1.r ?? entry.hymn.r ?? [])], k: 1, idx: [], seg: -1 };
    note = 'When a verse starts, tap the orange button as each new line begins.';
  }

  async function tapNext() {
    // Allow for reaction time; a tap right at the start counts from the start.
    const at = synth?.where(0.18) ?? synth?.where(0);
    if (!tap || !now || !at) return;
    if (at.seg.kind !== 'verse') {
      note = 'Wait for a verse to start.';
      return;
    }
    if (tap.seg < 0) tap.seg = at.index;
    if (tap.seg !== at.index) {
      tap = null;
      note = 'The verse ended before every line was tapped. Try again.';
      return;
    }
    // Line 1 starts on the first note, so each tap takes a later one.
    tap.idx.push(now.follow.tappedNote(now.tune, at.seg, at.t, [0, ...tap.idx]));
    tap.k++;
    note = '';
    if (tap.k < tap.lines.length) return;
    const idx = [0, ...tap.idx];
    tap = null;
    await timings?.save(entry.hymn.n, now.path, idx, entry.title);
    now.cache.clear();
    note = 'Timing saved for everyone.';
  }

  async function autoTiming() {
    if (!path) return;
    await timings?.clear(entry.hymn.n, path, entry.title);
    now?.cache.clear();
    note = 'Back to automatic timing.';
  }

  // ---- Auto DJ ----
  let upNext = $state<Entry | null>(null);
  /** The hymn played to its end: count it, and Auto DJ moves on. */
  function finished() {
    const chosen = upNext;
    stop();
    dj?.heard(entry, 1);
    if (dj?.on) {
      const n = chosen ?? dj.next(entry);
      if (n) dj.advance(n);
      else note = 'Auto DJ: no more hymns to choose from.';
    }
  }
  /** Stopped by the listener: how much was heard counts (early stops count against). */
  function stopByHand() {
    if (playing) dj?.heard(entry, synth?.progress() ?? 0);
    stop();
  }
  function skip() {
    const n = upNext ?? dj?.next(entry);
    stopByHand();
    if (n) dj?.advance(n);
  }
  // Auto DJ opened this hymn: start it after a short pause.
  $effect(() => {
    if (!autoplay || !path) return;
    const t = setTimeout(() => {
      autoplay = false;
      void play();
    }, 1500);
    return () => clearTimeout(t);
  });

  function stop() {
    tap = null;
    if (ticker) clearInterval(ticker);
    ticker = null;
    synth?.stop();
    playing = false;
    upNext = null;
    part = '';
    onfollow(null);
  }
  onDestroy(stop);
</script>

<div class="player" class:live={playing}>
  {#if !path}
    <p class="none">No music for this hymn yet.</p>
  {:else}
    <div class="main" title="Music: {source}">
      <button class="btn btn-primary" onclick={() => (playing ? stopByHand() : play())}>
        {playing ? '■ Stop' : loading ? 'Loading…' : '▶ Play'}
      </button>
      <span class="part" aria-live="polite">{part}</span>
      <button class="btn small" onclick={() => (open = !open)} aria-expanded={open}>
        Settings {open ? '▴' : '▾'}
      </button>
    </div>
    {#if dj}
      {@const mine = dj.likeOf(entry)}
      <div class="dj">
        <button class="btn small" aria-pressed={dj.on} class:on={dj.on} onclick={() => dj.setOn(!dj.on)}>
          <Icon name="shuffle" size={18} /> Auto DJ
        </button>
        {#if dj.on}
          <select
            aria-label="Which hymns"
            value={dj.book}
            onchange={(e) => dj.setBook(e.currentTarget.value as DjBook)}
          >
            {#each Object.entries(DJ_BOOKS) as [k, label] (k)}<option value={k}>{label}</option>{/each}
          </select>
          {#if playing}<button class="btn small" onclick={skip} aria-label="Skip to the next hymn">⏭</button>{/if}
        {/if}
        <span class="grow"></span>
        <button
          class="btn small"
          aria-pressed={mine > 0}
          class:on={mine > 0}
          onclick={() => dj.like(entry, 1)}
          aria-label="I like this hymn"
        >
          <Icon name="like" size={18} />
        </button>
        <button
          class="btn small"
          aria-pressed={mine < 0}
          class:on={mine < 0}
          onclick={() => dj.like(entry, -1)}
          aria-label="Not for me"
        >
          <Icon name="dislike" size={18} />
        </button>
      </div>
      {#if dj.on && upNext}
        <p class="hint" data-testid="up-next">Up next: {BOOK_TAG[upNext.book]} {upNext.num} · {upNext.title}</p>
      {/if}
    {/if}
    {#if elder && playing && timings}
      <div class="timing">
        {#if tap}
          <button class="btn tap" onclick={tapNext}>✋ Tap: “{tap.lines[tap.k]}”</button>
          <button class="btn small" onclick={() => ((tap = null), (note = ''))}>Cancel</button>
        {:else}
          <button class="btn small" onclick={tapStart} title="Tap along to set where each line starts">
            ✋ Set timing
          </button>
          {#if timed}<button class="btn small" onclick={autoTiming}>Auto timing</button>{/if}
        {/if}
      </div>
    {/if}
    {#if note}<p class="hint" role="status">{note}</p>{/if}
    {#if open}
      <div class="settings">
        <label>
          Voice
          <select bind:value={voice} onchange={remember}>
            <option value="organ">Organ</option>
            <option value="piano">Piano</option>
          </select>
        </label>
        <label>
          Speed {speed}%
          <input type="range" min="50" max="160" step="5" bind:value={speed} onchange={remember} />
        </label>
        <label>
          Key {transpose > 0 ? `+${transpose}` : transpose}
          <input type="range" min="-6" max="6" step="1" bind:value={transpose} onchange={remember} />
        </label>
        <label>
          Verses
          <select bind:value={verses}>
            {#each Array.from({ length: 12 }, (_, i) => i + 1) as n (n)}<option value={n}>{n}</option>{/each}
          </select>
        </label>
        <label class="check"><input type="checkbox" bind:checked={intro} onchange={remember} /> Intro</label>
        <p class="hint">Changes apply the next time you press Play.</p>
      </div>
    {/if}
    <!-- (Where the music is from: told when Settings is open, so less stands above the words.) -->
    {#if open}<p class="src">Music: {source}</p>{/if}
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  /* Play, Settings and Auto DJ share one row where they fit: more of the hymn shows on opening it. */
  .player {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
    margin: 0.75rem 0;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-surface);
    border: 1px solid var(--c-border);
  }
  /* While it plays, the player rides at the foot of the screen, above the tabs, as music apps do. */
  .player.live {
    position: sticky;
    bottom: calc(68px + env(safe-area-inset-bottom));
    z-index: 3;
    box-shadow: var(--shadow-md);
    border-color: color-mix(in srgb, var(--c-brand) 40%, var(--c-border));
  }
  @media (min-width: 1024px) {
    .player.live {
      bottom: 0.75rem;
    }
  }
  .main {
    flex: 1 1 14rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .part {
    flex: 1;
    color: var(--c-brand);
    font-weight: 600;
  }
  .small {
    padding: 0 0.75rem;
  }
  .dj {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .player > :global(:not(.main, .dj)) {
    flex: 1 1 100%;
  }
  .dj select {
    min-height: var(--tap);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-bg);
    padding: 0 0.5rem;
  }
  .dj .on {
    border-color: var(--c-brand);
    background: var(--c-accent);
  }
  .grow {
    flex: 1;
  }
  .timing {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
  .tap {
    flex: 1;
    background: #b45309;
    border-color: #b45309;
    color: #fff;
    font-weight: 600;
    text-align: left;
  }
  .settings {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    margin-top: 0.75rem;
  }
  .settings label {
    display: grid;
    gap: 0.25rem;
    font-size: var(--text-sm);
  }
  .settings select {
    min-height: var(--tap);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-bg);
    padding: 0 0.5rem;
  }
  .settings input[type='range'] {
    min-height: var(--tap);
  }
  .check {
    display: flex !important;
    align-items: center;
    gap: 0.5rem;
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  .hint,
  .src,
  .none {
    margin: 0.4rem 0 0;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .none {
    margin: 0;
  }
  .error {
    color: var(--c-bad);
    margin: 0.4rem 0 0;
  }
</style>
