<script lang="ts">
  import { here } from './device';
  /**
   * The reading voice (Bible and Study share it), and the voices to download (web app).
   * A downloaded voice is the most natural and works with no signal; it is large, so it is
   * only fetched when asked for, with its size shown first.
   */
  import { onWifi } from './content/background';
  import { downloadSize, downloadVoice, removeVoice } from './voice/piper';
  import {
    canSpeak,
    loadVoices,
    native,
    refreshDownloaded,
    say,
    setCast,
    setChristVoice,
    setVoice,
    speech,
    type Reading,
  } from './speech.svelte';

  /** christ: also offer a second voice for the words of Christ (the Bible, KJV). */
  /** cast: also offer character voices (the Bible, BSB). */
  /** busy: the download under way, for whoever shows this. */
  let {
    rate = 1,
    christ = false,
    cast = false,
    busy = $bindable(null),
  }: {
    rate?: number;
    christ?: boolean;
    cast?: boolean;
    busy?: { id: string; pct: number } | null;
  } = $props();
  const hasCast = $derived(speech.offered.some((v) => v.cast && speech.stored.includes(v.id)));
  loadVoices();

  let sizes = $state<Record<string, number>>({});
  let message = $state('');
  let sure = $state('');
  const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

  $effect(() => {
    for (const v of speech.offered)
      if (!speech.stored.includes(v.id)) void downloadSize(v.id).then((n) => (sizes = { ...sizes, [v.id]: n }));
  });

  async function download(id: string) {
    // On mobile data, a second tap confirms the size.
    if (!onWifi() && sure !== id) {
      sure = id;
      return;
    }
    sure = '';
    message = '';
    busy = { id, pct: 0 };
    try {
      await downloadVoice(id, (pct) => (busy = { id, pct }));
      await refreshDownloaded();
      if (speech.offered.find((v) => v.id === id)?.cast) {
        setCast(true);
        message = 'Downloaded. In the BSB, each person who speaks now has their own voice, even with no signal.';
      } else {
        setVoice(`piper:${id}`);
        message = 'Downloaded. It now reads the Bible and studies, even with no signal.';
      }
    } catch {
      message = 'The download stopped. Check the signal and try again; what was saved is kept.';
    } finally {
      busy = null;
    }
  }
  async function remove(id: string) {
    await removeVoice(id);
    await refreshDownloaded();
    message = `Removed from ${here}.`;
  }

  let trying: Reading | null = null;
  function tryIt() {
    trying?.stop();
    trying = say('The LORD is my shepherd; I shall not want.', rate);
    trying.done.catch(() => (message = 'This voice could not read here. Try another.'));
  }
</script>

<div class="voices" data-testid="voice-settings">
  {#if canSpeak()}
    <div class="pick">
      <label>
        Voice
        <select value={speech.choice} onchange={(e) => setVoice(e.currentTarget.value)}>
          <option value="">The best voice here</option>
          {#each ['Downloaded', 'This phone', 'This browser'] as group (group)}
            {@const list = speech.options.filter((o) => o.group === group)}
            {#if list.length}
              <optgroup label={group}>
                {#each list as o (o.key)}<option value={o.key}>{o.label}</option>{/each}
              </optgroup>
            {/if}
          {/each}
        </select>
      </label>
      <button type="button" class="btn small" onclick={tryIt}>Try it</button>
    </div>
    {#if christ}
      <label class="christ">
        Words of Christ (KJV, in red)
        <select value={speech.christ} onchange={(e) => setChristVoice(e.currentTarget.value)}>
          <option value="">The same voice</option>
          {#each ['Downloaded', 'This phone', 'This browser'] as group (group)}
            {@const list = speech.options.filter((o) => o.group === group && o.key !== speech.choice)}
            {#if list.length}
              <optgroup label={group}>
                {#each list as o (o.key)}<option value={o.key}>{o.label}</option>{/each}
              </optgroup>
            {/if}
          {/each}
        </select>
      </label>
    {/if}
    {#if cast}
      <label class="check">
        <input type="checkbox" checked={speech.cast} onchange={(e) => setCast(e.currentTarget.checked)} />
        <span>
          <b>Character voices</b> — the narrator, Jesus, God and each person who speaks, in their own voice (KJV and
          BSB).
          {#if !native && !hasCast && speech.offered.some((v) => v.cast)}
            Download “Character voices” below for 109 natural voices; until then, {here}’s own voices are used.
          {/if}
        </span>
      </label>
    {/if}
  {:else}
    <p class="hint">This browser cannot read aloud. Download a voice below.</p>
  {/if}

  {#if native}
    <p class="hint">
      The app uses {here}’s own voices. More natural ones can be added in the phone’s settings (Text-to-speech output).
    </p>
  {:else if speech.offered.length}
    <h3>Voices to download</h3>
    <p class="hint">
      A downloaded voice sounds more natural and works with no signal. It is large: download it on Wi-Fi.
    </p>
    <ul>
      {#each speech.offered as v (v.id)}
        {@const here = speech.stored.includes(v.id)}
        <li>
          <span><b>{v.label}</b> <span class="hint">{v.about}</span></span>
          {#if busy?.id === v.id}
            <span class="hint" aria-live="polite">Downloading… {busy.pct}%</span>
          {:else if here}
            <span class="acts">
              {#if v.cast}<span class="tag">Ready</span>
              {:else if speech.choice !== `piper:${v.id}`}
                <button type="button" class="btn small" onclick={() => setVoice(`piper:${v.id}`)}>Use</button>
              {:else}<span class="tag">In use</span>{/if}
              <button type="button" class="btn small" onclick={() => remove(v.id)}>Remove</button>
            </span>
          {:else}
            <button type="button" class="btn small" disabled={!!busy} onclick={() => download(v.id)}>
              {sure === v.id
                ? `Tap again: ${mb(sizes[v.id] ?? v.bytes)} on mobile data`
                : `Download (${mb(sizes[v.id] ?? v.bytes)})`}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
    <p class="credits">
      {speech.offered
        .map((v) => `${v.label}: ${v.credit.match(/CC [A-Z-]+ [\d.]+/)?.[0] ?? 'open licence'}`)
        .join(' · ')}.
      <a href="/voice/CREDITS.txt" target="_blank" rel="noopener">Credits and licences</a>
    </p>
  {/if}
  {#if message}<p class="hint" role="status">{message}</p>{/if}
</div>

<style>
  .voices {
    display: grid;
    gap: 0.6rem;
  }
  .pick {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.5rem;
  }
  .check {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    font-size: var(--text-sm);
  }
  .check input {
    width: 1.25rem;
    height: 1.25rem;
    margin-top: 0.15rem;
    flex: none;
  }
  .christ {
    display: grid;
    gap: 0.25rem;
    font-weight: 600;
  }
  .pick label {
    display: grid;
    gap: 0.25rem;
    flex: 1 1 14rem;
    font-weight: 600;
  }
  select {
    min-height: var(--tap);
    padding: 0 0.6rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    font-weight: 400;
  }
  h3 {
    margin: 0.4rem 0 0;
    font-size: var(--text);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .acts {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .tag {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--c-ok);
  }
  .hint,
  .credits {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .credits a {
    color: var(--c-brand);
  }
</style>
