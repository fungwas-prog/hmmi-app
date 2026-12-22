<script lang="ts">
  import Loading from '../../lib/Loading.svelte';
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
  <Loading label="Opening Finance…" />
{:then d}
  <Finance data={d.data} money={d.money} {uid} {ongo} />
{/await}
