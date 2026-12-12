<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { FinanceData } from '../../lib/data/finance.svelte';
  import Finance from './Finance.svelte';

  let { uid }: { uid: string } = $props();
  let data: FinanceData | null = null;

  async function load() {
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    data = new FinanceData(db, sync);
    return data;
  }
  const ready = load();
  onDestroy(() => data?.close());
</script>

{#await ready}
  <p class="muted" aria-busy="true">Opening Finance…</p>
{:then data}
  <Finance {data} {uid} />
{/await}

<style>
  .muted {
    color: var(--c-muted);
    text-align: center;
    margin: 2rem auto;
  }
</style>
