<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { PeopleData } from '../../lib/data/people.svelte';
  import People from './People.svelte';

  let {
    uid,
    elder,
    merger = elder,
    admin = false,
  }: { uid: string; elder: boolean; merger?: boolean; admin?: boolean } = $props();
  let data: PeopleData | null = null;

  async function load() {
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    data = new PeopleData(db);
    data.start();
    if (merger) data.watchDismissed();
    return { data, sync };
  }
  const ready = load();
  onDestroy(() => data?.stop());
</script>

{#await ready}
  <p class="muted" aria-busy="true">Opening People…</p>
{:then { data, sync }}
  <People {data} {sync} {elder} {merger} {admin} />
{:catch}
  <p role="alert">People could not open. Close the app and open it again.</p>
{/await}

<style>
  .muted {
    color: var(--c-muted);
    text-align: center;
  }
</style>
