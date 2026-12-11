<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { hymnsContent } from '../../lib/content/hymns.svelte';
  import { HymnPrefs } from '../../lib/content/prefs.svelte';
  import Hymns from './Hymns.svelte';

  let { uid }: { uid: string } = $props();
  let prefs: HymnPrefs | null = null;

  async function load() {
    void hymnsContent.load();
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    prefs = new HymnPrefs(db, sync, uid);
    return prefs;
  }
  const ready = load();
  onDestroy(() => prefs?.close());
</script>

{#await ready}
  <p class="muted" aria-busy="true">Opening the hymnal…</p>
{:then prefs}
  {#if hymnsContent.status === 'loading'}
    <p class="muted" aria-busy="true">Opening the hymnal…</p>
  {:else if hymnsContent.status === 'not-on-phone'}
    <p class="muted" role="alert">
      No internet, and the hymnal is not on this phone yet. Open Hymns once where there is a signal.
    </p>
  {:else if hymnsContent.status === 'error' || !hymnsContent.hymnal}
    <p class="muted" role="alert">Could not open the hymnal. Check the internet and try again.</p>
  {:else}
    <Hymns hymnal={hymnsContent.hymnal} {prefs} />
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
