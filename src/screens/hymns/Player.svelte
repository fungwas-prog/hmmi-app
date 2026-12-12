<script lang="ts">
  import { onDestroy } from 'svelte';
  import { tunePath, type Entry } from '../../../shared/hymns';
  import { hymnsContent } from '../../lib/content/hymns.svelte';
  import type { PlayOptions, Player as SynthPlayer, Tune, Voice } from '../../lib/music/synth';
  import type { Follow, Segment, Shape } from '../../lib/music/follow';

  let {
    entry,
    parts,
    playing = $bindable(false),
    onfollow,
  }: {
    entry: Entry;
    parts: { label: string; lines: string[] }[];
    playing?: boolean;
    onfollow: (f: Follow | null) => void;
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

  const path = $derived(hymnsContent.manifest ? tunePath(entry, hymnsContent.manifest.tunes) : null);
  const source = $derived(
    path?.startsWith('tunes/elder')
      ? 'added by HMMI Elders'
      : path?.startsWith('tunes/sdah')
        ? 'SDA Hymnal accompaniment (Christ In Song app)'
        : 'Christ In Song app',
  );

  // A new hymn: stop, and default the verses to how many it has.
  $effect(() => {
    verses = Math.max(1, Math.min(12, entry.verses.length || 1));
    stop();
  });

  function remember() {
    localStorage.setItem(KEY, JSON.stringify({ voice, speed, transpose, intro }));
  }

  async function play() {
    if (!path) return;
    error = '';
    const buf = await hymnsContent.tune(path);
    if (!buf) {
      error = navigator.onLine
        ? 'Could not download the music. Check the internet.'
        : 'No internet, and this tune is not saved on this phone yet. Tap “Save all tunes” next time you are online.';
      return;
    }
    try {
      const [{ Player, readTune }, follow] = await Promise.all([
        import('../../lib/music/synth'),
        import('../../lib/music/follow'),
      ]);
      synth ??= new Player();
      const tune = readTune(buf);
      const numbered = entry.verses.filter((v) => v.n).length || entry.verses.length || 1;
      const v1 = entry.verses[0];
      const syl = v1 ? [...v1.l, ...(v1.r ?? entry.hymn.r ?? [])].reduce((a, l) => a + follow.syllables(l), 0) : 0;
      const sh = follow.shape(tune, numbered, syl);
      const segs = follow.plan(sh, verses, intro);
      synth.play(tune, segs, { voice, speed, transpose, verses, intro }, sh.one ? 0.4 : 0, () => stop());
      playing = true;
      const times = new Map<number, { times: number[]; nl: number; vi: number; ri: number }>();
      let last = '';
      ticker = setInterval(() => {
        const at = synth?.where();
        if (!at) return;
        part = at.seg.kind === 'intro' ? '♪ Intro' : `♪ Verse ${at.seg.v + 1} of ${verses}`;
        const f = at.seg.kind === 'verse' ? place(follow, tune, sh, at.index, at.seg, at.t, times) : null;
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
  function place(
    follow: typeof import('../../lib/music/follow'),
    tune: Tune,
    sh: Shape,
    index: number,
    seg: Segment,
    t: number,
    cache: Map<number, { times: number[]; nl: number; vi: number; ri: number }>,
  ): Follow | null {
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
      c = { times: follow.passLineTimes(tune, sh, seg, lines), nl: parts[vi]!.lines.length, vi, ri };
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
    if (playing) stop();
    else void play();
  }

  function stop() {
    if (ticker) clearInterval(ticker);
    ticker = null;
    synth?.stop();
    playing = false;
    part = '';
    onfollow(null);
  }
  onDestroy(stop);
</script>

<div class="player">
  {#if !path}
    <p class="none">No music for this hymn yet.</p>
  {:else}
    <div class="main">
      <button class="btn btn-primary" onclick={() => (playing ? stop() : play())}>
        {playing ? '■ Stop' : '▶ Play'}
      </button>
      <span class="part" aria-live="polite">{part}</span>
      <button class="btn small" onclick={() => (open = !open)} aria-expanded={open}>Settings</button>
    </div>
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
    <p class="src">Music: {source}</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .player {
    margin: 0.75rem 0;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-surface);
    border: 1px solid var(--c-border);
  }
  .main {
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
