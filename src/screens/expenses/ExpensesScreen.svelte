<script lang="ts">
  import Loading from '../../lib/Loading.svelte';
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { ExpensesData } from '../../lib/data/expenses.svelte';
  import type { Role, Tab } from '../../../shared/roles';
  import Expenses from './Expenses.svelte';

  let {
    uid,
    roles,
    personId,
    name,
    ongo,
  }: { uid: string; roles: Role[]; personId: string; name: string; ongo?: (t: Tab) => void } = $props();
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
  <Loading label="Opening Approvals…" />
{:then data}
  <Expenses {data} {ongo} />
{/await}
