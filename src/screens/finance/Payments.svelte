<script lang="ts">
  import Empty from '../../lib/Empty.svelte';
  /**
   * Payments: requests approved (or routine, sent straight here) waiting for the Treasury to pay,
   * and what has been paid. Paying needs the cash in hand, the internet and a recent sign-in.
   */
  import { churchDate } from '../../../shared/attendance';
  import { METHODS, kwacha } from '../../../shared/finance';
  import type { ExpenseRequest } from '../../../shared/expenses';
  import { isTreasurer } from '../../../shared/roles';
  import type { ExpensesData } from '../../lib/data/expenses.svelte';
  import { confirmIdentity, secondsSinceSignIn } from '../../lib/auth';

  let { money }: { money: ExpensesData } = $props();

  const today = churchDate(Date.now());
  const toPay = $derived(
    money.requests.filter((r) => r.status === 'approved').sort((a, b) => a.date.localeCompare(b.date)),
  );
  const paid = $derived(
    money.requests
      .filter((r) => r.status === 'paid')
      .sort((a, b) => (b.paidDate ?? '').localeCompare(a.paidDate ?? '') || b.id.localeCompare(a.id)),
  );
  const total = (rs: ExpenseRequest[]) => rs.reduce((a, r) => a + r.amount, 0);
  const cash = $derived(money.summary.cash);
  let paying = $state('');
  let payDate = $state(today);
  let payMethod = $state('Cash');
  let payRef = $state('');
  let error = $state('');
  let busy = $state(false);
  let showPaid = $state(20);
  const short = (d: string | null) =>
    d
      ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
      : '';

  async function pay(e: SubmitEvent, r: ExpenseRequest) {
    e.preventDefault();
    error = '';
    if (!payDate) return void (error = 'Enter the date it was paid');
    if (!navigator.onLine) return void (error = 'Paying needs the internet. Try again when you are online.');
    busy = true;
    try {
      if ((await secondsSinceSignIn()) > 540) await confirmIdentity();
      await money.act(r.id, 'pay', '', { date: payDate, method: payMethod, ref: payRef });
      paying = '';
      payRef = '';
    } catch (err) {
      error = `Could not save: ${(err as Error).message}`;
    } finally {
      busy = false;
    }
  }
</script>

<section class="panel" aria-labelledby="to-pay">
  <h3 id="to-pay">
    Approved, waiting to be paid: {toPay.length}{#if toPay.length}
      · <span class="nb">{kwacha(total(toPay))}</span>{/if}
  </h3>
  <p class="muted">Cash in hand: <b>{kwacha(cash)}</b></p>
  {#if !toPay.length}<Empty icon="check" title="Nothing is waiting to be paid" />{/if}
  {#each toPay as r (r.id)}
    <article class="req" data-testid="to-pay">
      <div class="top">
        <b>{r.purpose}</b><span class="amt">{kwacha(r.amount)}</span>
      </div>
      <p class="meta">
        {[
          r.id,
          r.department ? `for ${r.department}` : null,
          `raised by ${r.requesterName}`,
          r.route === 'direct' ? 'no approval needed' : `approved by ${r.approverNames.join(', ')}`,
          r.neededBy ? `needed by ${short(r.neededBy)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {#if r.amount > cash}
        <p class="warn">Not enough cash in hand to pay this yet: {kwacha(cash)}.</p>
      {:else if isTreasurer(money.roles) && r.requestedBy !== money.uid}
        {#if paying === r.id}
          <form class="pay" onsubmit={(e) => pay(e, r)}>
            <label>Paid on <input type="date" bind:value={payDate} max={today} /></label>
            <label>
              Method
              <select bind:value={payMethod}>
                {#each METHODS as m (m)}<option>{m}</option>{/each}
              </select>
            </label>
            <label>Reference <input bind:value={payRef} maxlength="60" autocomplete="off" /></label>
            {#if error}<p class="error" role="alert">{error}</p>{/if}
            <div class="buttons">
              <button type="button" class="btn small" onclick={() => (paying = '')}>Cancel</button>
              <button class="btn btn-primary small" disabled={busy}>Paid {kwacha(r.amount)}</button>
            </div>
          </form>
        {:else}
          <button class="btn btn-primary small" onclick={() => ((paying = r.id), (error = ''), (payDate = today))}>
            Pay {kwacha(r.amount)}
          </button>
        {/if}
      {:else if r.requestedBy === money.uid}
        <p class="muted">Your own request: another Treasurer pays it.</p>
      {/if}
    </article>
  {/each}
</section>

<section class="panel" aria-labelledby="paid-title">
  <h3 id="paid-title">
    Paid: {paid.length}{#if paid.length}
      · <span class="nb">{kwacha(total(paid))}</span>{/if}
  </h3>
  {#if !paid.length}<p class="muted">Nothing has been paid yet.</p>{/if}
  {#each paid.slice(0, showPaid) as r (r.id)}
    <article class="req" data-testid="paid">
      <div class="top"><b>{r.purpose}</b><span class="amt ok">{kwacha(r.amount)}</span></div>
      <p class="meta">
        {[
          `Paid${r.paidDate ? ` ${short(r.paidDate)}` : ''} by ${r.paidName ?? 'the Treasury'}`,
          r.paidMethod,
          r.paidRef,
          r.id,
          r.department && `for ${r.department}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </article>
  {/each}
  {#if paid.length > showPaid}
    <button class="btn small" onclick={() => (showPaid += 20)}>Show more</button>
  {/if}
</section>

<style>
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 0.75rem;
    padding: 0.6rem 0.8rem;
  }
  .panel h3 {
    margin: 0 0 0.3rem;
  }
  .req {
    border-top: 1px solid var(--c-border);
    padding: 0.55rem 0;
    display: grid;
    gap: 0.3rem;
  }
  .top {
    display: flex;
    justify-content: space-between;
    gap: 0.6rem;
  }
  .amt {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .ok {
    color: var(--c-ok);
  }
  .meta,
  .muted {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .warn {
    margin: 0;
    padding: 0.4rem 0.6rem;
    border-radius: 0.5rem;
    font-size: var(--text-sm);
    background: color-mix(in srgb, var(--c-bad) 12%, var(--c-surface));
    color: var(--c-bad);
  }
  .pay {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.4rem;
  }
  .pay label {
    display: grid;
    gap: 0.2rem;
    font-size: var(--text-sm);
  }
  .buttons {
    display: flex;
    gap: 0.4rem;
    grid-column: 1 / -1;
  }
  .error {
    color: var(--c-bad);
    margin: 0;
    grid-column: 1 / -1;
  }
  .small {
    min-height: 40px;
  }
</style>
