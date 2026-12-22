<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { CheckInData } from '../../lib/data/checkin.svelte';
  import { churchDate } from '../../../shared/attendance';
  import CheckIn from './CheckIn.svelte';

  let { uid, onregister }: { uid: string; onregister?: () => void } = $props();

  const today = churchDate(Date.now());
  let data: CheckInData | null = null;

  async function load() {
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    data = new CheckInData(db);
    data.start(today);
    return { data, sync };
  }
  const ready = load();
  onDestroy(() => data?.stop());
</script>

{#await ready}
  <p class="muted" aria-busy="true">Opening the roll…</p>
{:then { data, sync }}
  <CheckIn {data} {sync} {today} {onregister} />
{:catch}
  <p role="alert">Check-In could not open. Close the app and open it again.</p>
{/await}

<style>
  .muted {
    color: var(--c-muted);
    text-align: center;
  }
</style>
