<script lang="ts">
  /**
   * Finance, in parts so no page is crowded: Overview (the Treasury at a glance), Receipts
   * (money in, week by week), Payments (approved requests to pay, and what was paid) and
   * Pledges (money promised). Requests are raised and approved on the Approvals page.
   */
  import { backTabs } from '../../lib/backTabs.svelte';
  import type { FinanceData } from '../../lib/data/finance.svelte';
  import type { ExpensesData } from '../../lib/data/expenses.svelte';
  import { refreshTreasury } from '../../lib/treasury';
  import type { Tab } from '../../../shared/roles';
  import Overview from './Overview.svelte';
  import Receipts from './Receipts.svelte';
  import Payments from './Payments.svelte';
  import Pledges from './Pledges.svelte';

  let { data, money, uid, ongo }: { data: FinanceData; money: ExpensesData; uid: string; ongo?: (t: Tab) => void } =
    $props();

  type View = 'overview' | 'receipts' | 'payments' | 'pledges';
  const VIEWS: [View, string][] = [
    ['overview', 'Overview'],
    ['receipts', 'Receipts'],
    ['payments', 'Payments'],
    ['pledges', 'Pledges'],
  ];
  const saved = sessionStorage.getItem('hmmi:finance-view') as View | null;
  let view = $state<View>(saved && VIEWS.some(([k]) => k === saved) ? saved : 'overview');
  // Brought up to date whenever Finance is opened.
  void refreshTreasury();

  const toPay = $derived(money.requests.filter((r) => r.status === 'approved').length);
  const pick = (v: View) => {
    view = v;
    sessionStorage.setItem('hmmi:finance-view', v);
  };
  // The phone's Back returns to the tab one was on before.
  backTabs(() => view, pick);
</script>

<section class="fin" aria-labelledby="fin-title">
  <h2 id="fin-title" class="visually-hidden">Finance</h2>
  <nav class="segs fit" aria-label="Parts of Finance">
    {#each VIEWS as [k, label] (k)}
      <button
        type="button"
        aria-current={view === k ? 'page' : undefined}
        class:on={view === k}
        onclick={() => pick(k)}
      >
        {label}{#if k === 'payments' && toPay}<span class="count">{toPay}</span>{/if}
      </button>
    {/each}
  </nav>
  {#if view === 'overview'}
    <Overview {data} {money} onview={pick} {ongo} />
  {:else if view === 'receipts'}
    <Receipts {data} {uid} />
  {:else if view === 'payments'}
    <Payments {money} />
  {:else}
    <Pledges {data} />
  {/if}
</section>

<style>
  .fin {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    gap: 0.75rem;
  }
  .count {
    min-width: 1.3rem;
    padding: 0 0.3rem;
    border-radius: 999px;
    background: var(--c-bad);
    color: var(--c-bad-ink);
    font-size: 0.72rem;
  }
</style>
