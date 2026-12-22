<script lang="ts">
  /**
   * Finance, in parts so no page is crowded: Overview (the Treasury at a glance), Receipts
   * (money in, week by week), Payments (approved requests to pay, and what was paid) and
   * Pledges (money promised). Requests are raised and approved on the Approvals page.
   */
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
</script>

<section class="fin" aria-labelledby="fin-title">
  <h2 id="fin-title" class="visually-hidden">Finance</h2>
  <nav class="views" aria-label="Parts of Finance">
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
  .views {
    display: flex;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    overflow: hidden;
    background: var(--c-surface);
  }
  .views button {
    min-height: var(--tap);
    border: 0;
    background: none;
    color: var(--c-muted);
    font: inherit;
    font-weight: 600;
    font-size: var(--text-sm);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    /* Each as wide as its words need, sharing what is left: none slides under its neighbour. */
    flex: 1 1 auto;
    min-width: 0;
    padding: 0 0.45rem;
    white-space: nowrap;
  }
  .views button.on {
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .count {
    min-width: 1.3rem;
    padding: 0 0.3rem;
    border-radius: 999px;
    background: var(--c-bad);
    color: #fff;
    font-size: 0.72rem;
  }
</style>
