<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { METHODS, kwacha, parseAmount } from '../../../shared/finance';
  import {
    FILTERS,
    STATUS_LABEL,
    expenseFunds,
    stepsFor,
    waitingFor,
    type ExpenseRequest,
    type Filter,
    type Step,
  } from '../../../shared/expenses';
  import type { ExpensesData } from '../../lib/data/expenses.svelte';
  import { isLeader, isTreasurer } from '../../../shared/roles';
  import { checkRequest } from '../../../shared/projects';
  import { confirmIdentity, secondsSinceSignIn } from '../../lib/auth';
  import Modal from '../../lib/Modal.svelte';
  import Attachments from '../../lib/Attachments.svelte';

  let { data }: { data: ExpensesData } = $props();

  const today = churchDate(Date.now());
  let filter = $state<Filter>('open');
  let open = $state('');
  let asking = $state(false);
  let toast = $state('');
  let error = $state('');
  let busy = $state(false);

  // New request
  let purpose = $state('');
  let amount = $state('');
  let neededBy = $state('');
  let department = $state('');
  let fund = $state('');
  let askError = $state('');

  // Step on the open request
  let note = $state('');
  let payDate = $state(today);
  let payMethod = $state('Cash');
  let payRef = $state('');

  const list = $derived(data.requests.filter(FILTERS[filter]));
  const count = (f: Filter) => data.requests.filter(FILTERS[f]).length;
  const funds = $derived(expenseFunds(data.funds));
  const LABEL: Record<Filter, string> = { open: 'Open', paid: 'Paid', rejected: 'Rejected', all: 'All' };
  const BUTTON: Record<Step, string> = {
    recommend: 'Recommend',
    'reject-treasurer': 'Reject',
    approve: 'Approve',
    'reject-elder': 'Reject',
    pay: 'Mark as paid',
  };

  const short = (d: string | null) =>
    d
      ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
      : '';

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 3000);
  }

  function toggle(r: ExpenseRequest) {
    open = open === r.id ? '' : r.id;
    note = '';
    payRef = '';
    payDate = today;
    error = '';
  }

  async function ask(e: SubmitEvent) {
    e.preventDefault();
    askError = '';
    const amt = parseAmount(amount);
    if (!purpose.trim()) return void (askError = 'Say what the money is for');
    if (amt === null) return void (askError = 'Enter the amount in kwacha, e.g. 450 or 450.50');
    busy = true;
    const id = await data.ask({ purpose, amount: amt, neededBy, department, fund });
    busy = false;
    asking = false;
    purpose = amount = neededBy = department = fund = '';
    filter = 'open';
    say(`Submitted ${id} · awaiting the Treasurer`);
  }

  async function act(r: ExpenseRequest, step: Step) {
    error = '';
    if (step.startsWith('reject') && !note.trim()) return void (error = 'Say why it is rejected');
    if (step === 'pay' && !payDate) return void (error = 'Enter the date it was paid');
    if (!navigator.onLine) return void (error = 'This step needs the internet. Try again when you are online.');
    busy = true;
    try {
      // Approving and paying out money need a recent sign-in.
      if ((step === 'approve' || step === 'pay') && (await secondsSinceSignIn()) > 540) {
        say('Choose your Google account to confirm it is you.');
        await confirmIdentity();
      }
      await data.act(r.id, step, note, { date: payDate, method: payMethod, ref: payRef });
      open = '';
      say(`${r.id}: ${BUTTON[step].toLowerCase()}${step === 'pay' ? '' : step.startsWith('reject') ? 'ed' : 'd'}`);
    } catch (err) {
      error = `Could not save: ${(err as Error).message}`;
    } finally {
      busy = false;
    }
  }
</script>

<section class="expenses" aria-labelledby="exp-title">
  <h2 id="exp-title" class="visually-hidden">Expenses</h2>
  <div class="bar">
    <div class="chips" role="tablist" aria-label="Show">
      {#each Object.keys(LABEL) as Filter[] as f (f)}
        <button role="tab" aria-selected={filter === f} class:on={filter === f} onclick={() => (filter = f)}>
          {LABEL[f]} ({count(f)})
        </button>
      {/each}
    </div>
    <span class="grow"></span>
    {#if isLeader(data.roles)}
      <button class="btn btn-primary" onclick={() => (asking = true)}>+ New request</button>
    {/if}
  </div>

  {#if !data.ready}
    <p class="muted" aria-busy="true">Loading requests…</p>
  {:else if !list.length}
    <p class="muted">
      No {filter === 'all' ? '' : LABEL[filter].toLowerCase() + ' '}requests.
      {#if !isLeader(data.roles)}What you ask for against an approved Planner budget line shows here.{/if}
    </p>
  {/if}

  {#each list as r (r.id)}
    {@const steps = stepsFor(r, data.uid, data.roles)}
    {@const wait = waitingFor(r)}
    <article class="req" data-testid="request">
      <button class="head" onclick={() => toggle(r)} aria-expanded={open === r.id}>
        <span class="purpose">{r.purpose}</span>
        <span class="amt">{kwacha(r.amount)}</span>
        <span class="meta">
          {r.id} · {r.department ?? 'No department'}{r.fund ? ` · ${r.fund}` : ''} · by {r.requesterName} · {short(
            r.date,
          )}
          {#if r.neededBy}· needed by {short(r.neededBy)}{/if}
        </span>
        <span class="badge {r.status}">{STATUS_LABEL[r.status]}</span>
      </button>
      {#if r.planId && r.budgetLineId && r.lineAmount != null && data.totals[r.planId]}
        {@const t = data.totals[r.planId]!}
        {@const c = checkRequest(r.amount, { id: r.budgetLineId, amount: r.lineAmount }, t, r.status !== 'rejected')}
        <div class="against" data-testid="against-line">
          <span>Approved budget line: <b>{kwacha(r.lineAmount)}</b></span>
          <span>Already requested against this line: <b>{kwacha(c.already)}</b></span>
          {#if t.project}<span>
              Project gifts confirmed: <b>{kwacha(t.confirmed)}</b> · paid out {kwacha(t.paid)}
            </span>{/if}
          {#if r.status !== 'paid' && r.status !== 'rejected'}
            {#if c.overLine}<span class="warn">⚠ With the other requests, this goes past the approved line.</span>{/if}
            {#if c.overFunds}<span class="warn">⚠ More is asked for this project than its confirmed gifts.</span>{/if}
          {/if}
        </div>
      {/if}
      {#if r.treasurerName || r.elderName || r.paidName}
        <ul class="hist">
          {#if r.treasurerName}
            <li>
              {r.status === 'rejected' && !r.elderName ? '✗ Rejected' : '✓ Recommended'} by {r.treasurerName}{r.treasurerNote
                ? ` — “${r.treasurerNote}”`
                : ''}
            </li>
          {/if}
          {#if r.elderName}
            <li>
              {r.status === 'rejected' ? '✗ Rejected' : '✓ Approved'} by {r.elderName}{r.elderNote
                ? ` — “${r.elderNote}”`
                : ''}
            </li>
          {/if}
          {#if r.paidName}
            <li>
              <Icon name="cash" size={16} /> Paid by {r.paidName} on {short(r.paidDate)} · {r.paidMethod}{r.paidRef
                ? ` · ${r.paidRef}`
                : ''}
            </li>
          {/if}
        </ul>
      {/if}
      {#if open === r.id}
        {#if r.status === 'paid' && r.requestedBy === data.uid}
          <p class="bought">
            <Icon name="receipt" size={18} /> Bought it? Add the receipt and a photo of what was bought, for the Treasury’s
            records.
          </p>
        {/if}
        <Attachments
          uid={data.uid}
          collectionPath="expenseRequests/{r.id}/files"
          storagePrefix="expenses/{r.id}"
          canAdd={r.requestedBy === data.uid || isTreasurer(data.roles)}
          labels={['Invoice / quotation', 'Receipt', 'Photo of what was bought', 'Proof of payment', 'Other']}
          title="Invoices and receipts"
        />
        <div class="act">
          {#if steps.includes('pay')}
            <div class="form grid">
              <label>Paid on <input type="date" bind:value={payDate} max={today} /></label>
              <label>
                Method
                <select bind:value={payMethod}>
                  {#each METHODS as m (m)}<option>{m}</option>{/each}
                </select>
              </label>
              <label>Reference <input bind:value={payRef} maxlength="60" autocomplete="off" /></label>
            </div>
          {:else if steps.length}
            <label class="stack">
              Comment {steps.some((s) => s.startsWith('reject')) ? '(needed to reject)' : ''}
              <input bind:value={note} maxlength="300" autocomplete="off" />
            </label>
          {:else if wait}
            <p class="muted">
              Waiting for {wait}.{r.requestedBy === data.uid ? ' You cannot review your own request.' : ''}
            </p>
          {/if}
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          {#if steps.length}
            <div class="buttons">
              {#each steps as s (s)}
                <button
                  class="btn"
                  class:btn-primary={!s.startsWith('reject')}
                  class:no={s.startsWith('reject')}
                  disabled={busy}
                  onclick={() => act(r, s)}
                >
                  {BUTTON[s]}
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    </article>
  {/each}
  <p class="muted">
    The Treasurer recommends, an Elder approves (not the one who recommended), and the Treasurer marks it paid. Nobody
    reviews their own request; steps cannot be skipped.
  </p>
</section>

{#if asking}
  <Modal title="New expense request" onclose={() => (asking = false)}>
    <form class="form" onsubmit={ask}>
      <label class="stack">
        Purpose
        <input bind:value={purpose} maxlength="200" autocomplete="off" placeholder="What is the money for?" />
      </label>
      <div class="grid">
        <label>
          Amount (K) <input bind:value={amount} inputmode="decimal" autocomplete="off" placeholder="0.00" />
        </label>
        <label>Needed by <input type="date" bind:value={neededBy} min={today} /></label>
        <label>Department <input bind:value={department} maxlength="80" autocomplete="off" /></label>
        <label>
          Category
          <select bind:value={fund}>
            <option value="">—</option>
            {#each funds as f (f)}<option>{f}</option>{/each}
          </select>
        </label>
      </div>
      <p class="muted">Asked by {data.myName}.</p>
      {#if askError}<p class="error" role="alert">{askError}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (asking = false)}>Cancel</button>
        <button class="btn btn-primary" disabled={busy}>Submit request</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .bought {
    margin: 0.4rem 0 0;
    padding: 0.4rem 0.7rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .expenses {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .grow {
    flex: 1;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .chips button {
    min-height: var(--tap);
    padding: 0 0.9rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-surface);
    cursor: pointer;
  }
  .chips button.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    font-weight: 600;
  }
  .req {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .head {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.25rem 1rem;
    width: 100%;
    padding: 0.75rem 1rem;
    border: 0;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .purpose {
    font-weight: 600;
  }
  .amt {
    font-weight: 700;
    text-align: right;
  }
  .meta {
    grid-column: 1 / -1;
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .badge {
    justify-self: start;
    font-size: var(--text-sm);
    padding: 0.1rem 0.6rem;
    border-radius: 999px;
    border: 1px solid currentColor;
    color: var(--c-wait);
  }
  .badge.reviewed {
    color: var(--c-brand);
  }
  .badge.approved {
    color: var(--c-ok);
  }
  .badge.paid {
    color: var(--c-muted);
  }
  .badge.rejected {
    color: var(--c-bad);
  }
  .against {
    display: grid;
    gap: 0.15rem;
    margin: 0.4rem 0 0;
    padding: 0.5rem 0.6rem;
    border-radius: var(--radius);
    background: var(--c-bg);
    font-size: var(--text-sm);
  }
  .against .warn {
    color: var(--c-bad);
    font-weight: 600;
  }
  .hist {
    margin: 0;
    padding: 0 1rem 0.6rem 2rem;
    font-size: var(--text-sm);
  }
  .act {
    border-top: 1px solid var(--c-border);
    padding: 0.75rem 1rem;
  }
  .act .grid {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  }
  .act label {
    display: grid;
    gap: 0.25rem;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
  .no {
    color: var(--c-bad);
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .error {
    color: var(--c-bad);
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 20;
    padding: 0.6rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
</style>
