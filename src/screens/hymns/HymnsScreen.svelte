<script lang="ts">
  import { here } from '../../lib/device';
  import Loading from '../../lib/Loading.svelte';
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { hymnsContent } from '../../lib/content/hymns.svelte';
  import { HymnPrefs } from '../../lib/content/prefs.svelte';
  import { HymnTimings } from '../../lib/content/timings.svelte';
  import Hymns from './Hymns.svelte';

  let { uid, elder = false }: { uid: string; elder?: boolean } = $props();
  let prefs: HymnPrefs | null = null;
  let timings: HymnTimings | null = $state(null);

  async function load() {
    void hymnsContent.load();
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    prefs = new HymnPrefs(db, sync, uid);
    timings = new HymnTimings(db, sync);
    return prefs;
  }
  const ready = load();
  onDestroy(() => {
    prefs?.close();
    timings?.close();
  });
</script>

{#await ready}
  <Loading label="Opening the hymnal…" />
{:then prefs}
  {#if hymnsContent.status === 'loading'}
    <Loading label="Opening the hymnal…" />
  {:else if hymnsContent.status === 'not-on-phone'}
    <p class="muted" role="alert">
      No internet, and the hymnal is not on {here} yet. Open Hymns once where there is a signal.
    </p>
  {:else if hymnsContent.status === 'error' || !hymnsContent.hymnal}
    <p class="muted" role="alert">Could not open the hymnal. Check the internet and try again.</p>
  {:else}
    <Hymns hymnal={hymnsContent.hymnal} {prefs} {timings} {elder} />
  {/if}
{/await}

<style>
  .muted {
    color: var(--c-muted);
    text-align: center;
    max-width: 30rem;
    margin: 2rem auto;
  }
</style>
