<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { FinanceData } from '../../lib/data/finance.svelte';
  import { ExpensesData } from '../../lib/data/expenses.svelte';
  import type { Role, Tab } from '../../../shared/roles';
  import Finance from './Finance.svelte';

  let {
    uid,
    roles,
    personId,
    name,
    ongo,
  }: { uid: string; roles: Role[]; personId: string; name: string; ongo?: (t: Tab) => void } = $props();
  let data: FinanceData | null = null;
  let money: ExpensesData | null = null;

  async function load() {
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    data = new FinanceData(db, sync);
    money = new ExpensesData(db, sync, uid, roles, personId, name);
    return { data, money };
  }
  const ready = load();
  onDestroy(() => {
    data?.close();
    money?.close();
  });
</script>

{#await ready}
  <p class="muted" aria-busy="true">Opening Finance…</p>
{:then d}
  <Finance data={d.data} money={d.money} {uid} {ongo} />
{/await}

<style>
  .muted {
    color: var(--c-muted);
    text-align: center;
    margin: 2rem auto;
  }
</style>
