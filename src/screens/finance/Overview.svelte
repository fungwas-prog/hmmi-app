<script lang="ts">
  /** The Treasury at a glance (kept by the server), and each project's money. */
  import { kwacha } from '../../../shared/finance';
  import type { FinanceData } from '../../lib/data/finance.svelte';
  import type { ExpensesData } from '../../lib/data/expenses.svelte';
  import type { Tab } from '../../../shared/roles';

  let {
    data,
    money,
    onview,
    ongo,
  }: {
    data: FinanceData;
    money: ExpensesData;
    onview: (v: 'receipts' | 'payments' | 'pledges') => void;
    ongo?: (t: Tab) => void;
  } = $props();

  const s = $derived(money.summary);
  const waiting = $derived(money.requests.filter((r) => r.status === 'submitted'));
  const toPay = $derived(money.requests.filter((r) => r.status === 'approved'));
  const projects = $derived(
    data.projects
      .map((p) => ({ ...p, m: s.projects[p.id] ?? { received: 0, paid: 0, held: 0 } }))
      .filter((p) => p.m.received || p.m.paid || p.m.held || p.status !== 'done'),
  );
  const tiles = $derived([
    ['Received', s.received, 'received'],
    ['Still promised', s.promised, 'promised'],
    ['Paid out', s.paidOut, 'paid-out'],
    ['Cash in hand', s.cash, 'cash'],
    ['Approved, not yet paid', s.held, 'held'],
    ['Free to approve', s.free, 'free'],
  ] as const);
</script>

<div class="tiles">
  {#each tiles as [label, n, id] (id)}
    <div class="tile" data-testid="tile-{id}">
      <span>{label}</span>
      {#if money.summaryReady}<b class:neg={n < 0}>{kwacha(n)}</b>{:else}<b class="skel" aria-busy="true">K</b>{/if}
    </div>
  {/each}
</div>

{#if s.unconfirmed}
  <p class="note">
    {kwacha(s.unconfirmed)} in receipts and collections is waiting to be confirmed, and is not counted yet.
    <button class="link" onclick={() => onview('receipts')}>Receipts ›</button>
  </p>
{/if}
{#if s.cash < 0}
  <p class="note bad">More has been paid out than received, by {kwacha(-s.cash)}. Check for money not yet recorded.</p>
{/if}

<div class="todo">
  <button class="row" onclick={() => ongo?.('expenses')}>
    <b>{waiting.length}</b> waiting for approval{waiting.length
      ? ` · ${kwacha(waiting.reduce((a, r) => a + r.amount, 0))}`
      : ''}
    <span class="chev">Approvals ›</span>
  </button>
  <button class="row" onclick={() => onview('payments')}>
    <b>{toPay.length}</b> approved, waiting to be paid{toPay.length
      ? ` · ${kwacha(toPay.reduce((a, r) => a + r.amount, 0))}`
      : ''}
    <span class="chev">Payments ›</span>
  </button>
  <button class="row" onclick={() => onview('pledges')}>
    <b>{data.pledges.filter((p) => p.status === 'open').length}</b> open pledges · {kwacha(s.promised)} still promised
    <span class="chev">Pledges ›</span>
  </button>
</div>

{#if projects.length}
  <section class="panel">
    <h3>By project</h3>
    <div class="scroll hscroll">
      <table>
        <thead>
          <tr><th>Project</th><th class="r">Money in</th><th class="r">Paid out</th><th class="r">Approved</th></tr>
        </thead>
        <tbody>
          {#each projects as p (p.id)}
            <tr>
              <td>{p.title}</td>
              <td class="r">{kwacha(p.m.received)}</td>
              <td class="r">{kwacha(p.m.paid)}</td>
              <td class="r">{kwacha(p.m.held)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{/if}
<p class="muted">
  Cash in hand is the cash held at the start{money.rules.openingDate ? ` (${money.rules.openingDate})` : ''}, plus
  receipts and collections that have been confirmed, less what has been paid out. The Admin sets the starting cash under
  Approvals › Approval rules.
</p>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.6rem;
  }
  .tile {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 0.75rem;
    padding: 0.6rem 0.8rem;
    display: grid;
  }
  .tile span {
    font-size: 0.75rem;
    color: var(--c-muted);
  }
  .tile b {
    font-size: 1.2rem;
    font-variant-numeric: tabular-nums;
  }
  .neg {
    color: var(--c-bad);
  }
  .note {
    margin: 0;
    padding: 0.55rem 0.8rem;
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--c-wait) 14%, var(--c-surface));
    font-size: var(--text-sm);
  }
  .note.bad {
    background: color-mix(in srgb, var(--c-bad) 12%, var(--c-surface));
    color: var(--c-bad);
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--c-brand);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .todo {
    display: grid;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 0.75rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    min-height: 48px;
    padding: 0.4rem 0.8rem;
    border: 0;
    border-top: 1px solid var(--c-border);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .row:first-child {
    border-top: 0;
  }
  .chev {
    margin-left: auto;
    color: var(--c-brand);
    font-weight: 600;
    font-size: var(--text-sm);
  }
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 0.75rem;
    padding: 0.6rem 0.8rem;
  }
  .panel h3 {
    margin: 0 0 0.4rem;
  }
  .scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  th,
  td {
    padding: 0.35rem 0.4rem;
    border-top: 1px solid var(--c-border);
    text-align: left;
  }
  .r {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
</style>
