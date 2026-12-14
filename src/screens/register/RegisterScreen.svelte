<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import type { Role } from '../../../shared/roles';
  import { RegisterData } from '../../lib/data/register.svelte';
  import { churchDate } from '../../../shared/attendance';
  import Register from './Register.svelte';

  let { uid, roles }: { uid: string; roles: Role[] } = $props();
  let data: RegisterData | null = null;
  const today = churchDate(Date.now());
  async function load() {
    data = new RegisterData(await getDb(), await syncFor(uid), uid, roles);
    data.start();
    return data;
  }
  const ready = load();
  onDestroy(() => data?.stop());
</script>

{#await ready}
  <p class="muted" aria-busy="true">Opening the Register…</p>
{:then data}
  <Register {data} {today} />
{:catch}
  <p role="alert">The Register could not open. Close the app and open it again.</p>
{/await}

<style>
  .muted {
    color: var(--c-muted);
    text-align: center;
  }
</style>
