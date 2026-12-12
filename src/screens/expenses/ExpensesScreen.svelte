<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { ExpensesData } from '../../lib/data/expenses.svelte';
  import type { Role } from '../../../shared/roles';
  import Expenses from './Expenses.svelte';

  let { uid, roles, personId, name }: { uid: string; roles: Role[]; personId: string; name: string } = $props();
  let data: ExpensesData | null = null;

  async function load() {
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    data = new ExpensesData(db, sync, uid, roles, personId, name);
    return data;
  }
  const ready = load();
  onDestroy(() => data?.close());
</script>

{#await ready}
  <p class="muted" aria-busy="true">Opening Expenses…</p>
{:then data}
  <Expenses {data} />
{/await}

<style>
  .muted {
    color: var(--c-muted);
    text-align: center;
    margin: 2rem auto;
  }
</style>
