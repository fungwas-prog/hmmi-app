<script lang="ts">
  import { onDestroy } from 'svelte';
  import { tunePath, type Entry } from '../../../shared/hymns';
  import { hymnsContent } from '../../lib/content/hymns.svelte';
  import type { PlayOptions, Player as SynthPlayer, Voice } from '../../lib/music/synth';

  let { entry }: { entry: Entry } = $props();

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
  let playing = $state(false);
  let part = $state<string>('');
  let error = $state('');
  let open = $state(false);
  let synth: SynthPlayer | null = null;

  const path = $derived(hymnsContent.manifest ? tunePath(entry, hymnsContent.manifest.tunes) : null);
  const source = $derived(
    path?.startsWith('tunes/sdah') ? 'SDA Hymnal accompaniment (Christ In Song app)' : 'Christ In Song app',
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
      const { Player, readTune } = await import('../../lib/music/synth');
      synth ??= new Player();
      const tune = readTune(buf);
      synth.play(
        tune,
        { voice, speed, transpose, verses, intro },
        (v) => (part = v === 0 ? '♪ Intro' : `♪ Verse ${v} of ${verses}`),
        () => ((playing = false), (part = '')),
      );
      playing = true;
    } catch (e) {
      error = (e as Error).message || 'This browser cannot play music';
    }
  }

  function stop() {
    synth?.stop();
    playing = false;
    part = '';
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
