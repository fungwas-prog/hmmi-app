<script lang="ts">
  import { showDate } from '../../../shared/dates';
  import Loading from '../../lib/Loading.svelte';
  /**
   * Approvals: requests for church money, approved by the church's rules (shared/approvals.ts).
   * Anyone with a church role raises one; Elders and Treasurers see and decide them all;
   * everyone else sees their own. The Treasury pays an approved request (Finance › Payments).
   */
  import { onDestroy, untrack } from 'svelte';
  import Icon from '../../lib/Icon.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { kwacha, parseAmount } from '../../../shared/finance';
  import { expenseFunds, stepsFor, waitingFor, type ExpenseRequest, type Step } from '../../../shared/expenses';
  import { guessDepartment, guessKind, routeFor, routeText, type ApprovalRules } from '../../../shared/approvals';
  import type { ExpensesData } from '../../lib/data/expenses.svelte';
  import { isAdmin, isElder, isLeader, isTreasurer, type Tab } from '../../../shared/roles';
  import { checkRequest } from '../../../shared/projects';
  import { confirmIdentity, secondsSinceSignIn } from '../../lib/auth';
  import { refreshTreasury } from '../../lib/treasury';
  import Modal from '../../lib/Modal.svelte';
  import MoneyIn from './MoneyIn.svelte';
  import Attachments from '../../lib/Attachments.svelte';

  let { data, ongo }: { data: ExpensesData; ongo?: (t: Tab) => void } = $props();

  const today = churchDate(Date.now());
  const decider = $derived(isTreasurer(data.roles) || isElder(data.roles));
  // Opened from the app's search: that request.
  const wanted = sessionStorage.getItem('hmmi:open-request') ?? '';
  sessionStorage.removeItem('hmmi:open-request');
  let open = $state(wanted);
  const showWanted = (el: HTMLElement, id: string) => {
    if (wanted && id === wanted) el.scrollIntoView({ block: 'center' });
  };
  let asking = $state(false);
  let toast = $state('');
  let error = $state('');
  let busy = $state(false);
  // Brought up to date when the page is opened.
  void refreshTreasury();

  // A new request
  let purpose = $state('');
  let amount = $state('');
  let category = $state('Other');
  let department = $state('');
  let neededBy = $state('');
  let fund = $state('');
  let askError = $state('');

  // Declining the open request
  let declining = $state('');
  let reason = $state('');

  // Filled in from what the money is for, until the person chooses for themselves.
  let ownKind = $state(false);
  let ownDept = $state(false);
  $effect(() => {
    if (!asking) return;
    const [p, routine, depts, mine] = [purpose, data.rules.routine, data.departments, data.mine];
    if (!untrack(() => ownKind)) category = guessKind(p, routine) || 'Other';
    if (!untrack(() => ownDept)) department = guessDepartment(p, depts, mine);
  });

  const funds = $derived(expenseFunds(data.funds));
  const free = $derived(data.summary.free);
  const amt = $derived(parseAmount(amount) ?? 0);
  const preview = $derived(amt > 0 ? routeFor(amt, category, isTreasurer(data.roles), data.rules) : null);

  const SECTIONS: [ExpenseRequest['status'], string][] = [
    ['submitted', 'Waiting for approval'],
    ['approved', 'Approved, waiting to be paid'],
    ['paid', 'Paid'],
    ['rejected', 'Declined'],
  ];
  const of = (st: ExpenseRequest['status']) => data.requests.filter((r) => r.status === st);
  const total = (rs: ExpenseRequest[]) => rs.reduce((a, r) => a + r.amount, 0);
  const short = (d: string | null) => (d ? showDate(d) : '');
  // Nothing goes ahead before the money is there.
  const short_ = (r: ExpenseRequest) => decider && r.status === 'submitted' && r.amount > free;

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 3000);
  }

  async function ask(e: SubmitEvent) {
    e.preventDefault();
    askError = '';
    if (!purpose.trim()) return void (askError = 'Say what the money is for');
    if (!(amt > 0)) return void (askError = 'Enter the amount in kwacha, e.g. 450 or 450.50');
    busy = true;
    // The Treasury's figures may still be on their way (the page was only just opened): what is
    // free decides where the request goes, so wait for them a moment before deciding.
    for (let i = 0; i < 40 && !data.summaryReady; i++) await new Promise((ok) => setTimeout(ok, 100));
    const x = routeFor(amt, category, isTreasurer(data.roles), data.rules);
    const id = await data.ask({
      purpose,
      amount: amt,
      neededBy,
      department,
      fund,
      category,
      straight: x.route === 'direct' && amt <= free,
    });
    busy = false;
    asking = false;
    purpose = amount = neededBy = department = fund = '';
    category = 'Other';
    ownKind = ownDept = false;
    say(
      `${id}: ${x.route === 'direct' ? (amt <= free ? 'sent to the Treasury' : 'waiting for the money') : 'waiting for approval'}`,
    );
  }

  // A decline can be taken back for ten minutes (the clock is looked at every half minute).
  const UNDO_MS = 10 * 60_000;
  let now = $state(Date.now());
  const tick = setInterval(() => (now = Date.now()), 30_000);
  onDestroy(() => clearInterval(tick));
  // (Its section opens by itself while it can be taken back, so the button is in sight.)
  const undoable = (r: ExpenseRequest) =>
    r.status === 'rejected' && r.declineBy === data.uid && !!r.declinedAt && now - r.declinedAt < UNDO_MS;
  async function undo(r: ExpenseRequest) {
    busy = true;
    error = '';
    try {
      await data.undoDecline(r.id);
      say(`${r.id}: the decline is taken back; it is waiting again`);
    } catch {
      say('It could not be taken back. Ten minutes may have passed, or there is no internet.');
    } finally {
      busy = false;
    }
  }
  async function act(r: ExpenseRequest, step: Step) {
    error = '';
    if (step === 'decline' && !reason.trim()) return void (error = 'Say why it is declined');
    if (!navigator.onLine) return void (error = 'This needs the internet. Try again when you are online.');
    busy = true;
    try {
      // Approving money needs a recent sign-in.
      if (step === 'approve' && (await secondsSinceSignIn()) > 540) {
        say('Choose your Google account to confirm it is you.');
        await confirmIdentity();
      }
      await data.act(r.id, step, reason);
      declining = '';
      reason = '';
      say(`${r.id}: ${step === 'approve' ? 'approved' : step === 'decline' ? 'declined' : 'sent to the Treasury'}`);
    } catch (err) {
      error = `Could not save: ${(err as Error).message}`;
    } finally {
      busy = false;
    }
  }

  function toPayments() {
    sessionStorage.setItem('hmmi:finance-view', 'payments');
    ongo?.('finance');
  }

  // The church's approval rules (the Admin).
  let editRules = $state<(ApprovalRules & { routineText: string }) | null>(null);
  function openRules() {
    editRules = { ...data.rules, routineText: data.rules.routine.join(', ') };
  }
  async function saveRules(e: SubmitEvent) {
    e.preventDefault();
    const r = editRules!;
    await data.saveRules({
      threshold: Math.max(0, Number(r.threshold) || 0),
      eldersNeeded: Math.min(10, Math.max(1, Math.round(Number(r.eldersNeeded) || 1))),
      routine: r.routineText
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      openingBalance: Math.max(0, Number(r.openingBalance) || 0),
      openingDate: r.openingDate || null,
    });
    editRules = null;
    say('Approval rules saved');
  }
</script>

<section class="appr" aria-labelledby="appr-title">
  <header class="phead">
    <div class="ph-row">
      <h2 id="appr-title" class="visually-hidden">Approvals</h2>
      {#if isLeader(data.roles)}
        <button class="btn btn-primary fab" onclick={() => (asking = true)}>+ Raise a request</button>
      {:else}
        <p class="muted mine">
          Your own money requests and where each has got to. To ask for money for an event or project, open its card in
          the Planner and use Money request.
        </p>
      {/if}
    </div>
    {#if decider}
      <div class="tiles">
        <div class="tile" data-testid="free">
          <span>Free to approve</span>
          {#if data.summaryReady}<b class:neg={free < 0}>{kwacha(free)}</b>{:else}<b class="skel">K</b>{/if}
        </div>
        <div class="tile">
          <span>Approved, not yet paid</span>
          {#if data.summaryReady}<b>{kwacha(data.summary.held)}</b>{:else}<b class="skel">K</b>{/if}
        </div>
        <div class="tile">
          <span>Cash in hand</span>
          {#if data.summaryReady}<b>{kwacha(data.summary.cash)}</b>{:else}<b class="skel">K</b>{/if}
        </div>
      </div>
    {/if}
  </header>

  <MoneyIn />

  {#if !data.ready}
    <Loading label="Opening the requests…" />
  {/if}

  {#if data.ready && !decider && !data.requests.length}
    <p class="muted none" data-testid="no-requests">You have no money requests. Any you make will show here.</p>
  {/if}

  {#each SECTIONS as [st, title] (st)}
    {@const rows = of(st)}
    {#if rows.length || (st === 'submitted' && (decider || data.requests.length))}
      <details
        class="sec"
        open={st === 'submitted' || st === 'approved' || rows.some((r) => r.id === wanted || undoable(r))}
        data-testid="section-{st}"
      >
        <summary>
          <b>{title}: {rows.length}</b>{#if rows.length}<span class="muted"> · {kwacha(total(rows))}</span>{/if}
        </summary>
        {#if !rows.length}
          <p class="muted empty">
            {decider ? 'Nothing is waiting for approval.' : 'None of your requests is waiting.'}
          </p>
        {/if}
        {#each rows as r (r.id)}
          {@const steps = stepsFor(r, data.uid, data.roles)}
          {@const wait = waitingFor(r)}
          <article class="req" data-testid="request" use:showWanted={r.id}>
            <button
              class="head"
              onclick={() => ((open = open === r.id ? '' : r.id), (error = ''))}
              aria-expanded={open === r.id}
            >
              <span class="purpose">{r.purpose}</span>
              <span class="amt">{kwacha(r.amount)}</span>
              <span class="meta">
                {[
                  r.id,
                  r.category,
                  r.department ? `for ${r.department}` : null,
                  `raised by ${r.requesterName}`,
                  short(r.date),
                  r.neededBy ? `needed by ${short(r.neededBy)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </button>
            <p class="line" data-testid="request-line">
              {#if r.status === 'submitted'}
                {wait}{r.approverNames.length ? ` Approved by ${r.approverNames.join(', ')}.` : ''}
              {:else if r.status === 'approved'}
                {r.route === 'direct' ? 'Went straight to the Treasury.' : `Approved by ${r.approverNames.join(', ')}.`}
                Waiting for the Treasury to pay it.
              {:else if r.status === 'paid'}
                {[
                  `Paid${r.paidDate ? ` on ${short(r.paidDate)}` : ''} by ${r.paidName ?? 'the Treasury'}`,
                  r.paidMethod,
                  r.paidRef,
                ]
                  .filter(Boolean)
                  .join(' · ')}.
                {r.route === 'direct' ? 'No approval was needed.' : `Approved by ${r.approverNames.join(', ')}.`}
              {:else}
                Declined by {r.declineName ?? 'an approver'}{r.declineNote ? `: “${r.declineNote}”` : '.'}
              {/if}
            </p>
            {#if undoable(r)}
              <!-- (A slip of the finger: whoever declined may take it back for ten minutes.) -->
              <p class="acts">
                <button class="btn small" disabled={busy} onclick={() => undo(r)}>Undo the decline</button>
                <span class="muted">
                  for the next {Math.max(1, Math.ceil((UNDO_MS - (now - (r.declinedAt ?? now))) / 60000))} min
                </span>
              </p>
            {/if}
            {#if short_(r)}
              <p class="warn" role="note">
                It cannot go ahead yet: it needs {kwacha(r.amount)} and {kwacha(Math.max(0, free))} is free. Record the money
                in Finance first.
              </p>
            {/if}
            {#if r.planId && r.budgetLineId && r.lineAmount != null && data.totals[r.planId]}
              {@const t = data.totals[r.planId]!}
              {@const c = checkRequest(
                r.amount,
                { id: r.budgetLineId, amount: r.lineAmount },
                t,
                r.status !== 'rejected',
              )}
              <div class="against" data-testid="against-line">
                <span>Approved budget line: <b>{kwacha(r.lineAmount)}</b></span>
                <span>Already requested against this line: <b>{kwacha(c.already)}</b></span>
                {#if t.project}<span>Project gifts confirmed: <b>{kwacha(t.confirmed)}</b></span>{/if}
              </div>
            {/if}
            {#if steps.length || (r.status === 'approved' && isTreasurer(data.roles) && r.requestedBy !== data.uid)}
              <div class="buttons">
                {#if steps.includes('approve')}
                  <button
                    class="btn btn-primary small"
                    aria-label="✓ Approve"
                    disabled={busy || short_(r)}
                    onclick={() => act(r, 'approve')}
                  >
                    ✓ Approve {kwacha(r.amount)}
                  </button>
                {/if}
                {#if steps.includes('send')}
                  <button class="btn btn-primary small" disabled={busy || short_(r)} onclick={() => act(r, 'send')}>
                    Send to the Treasury
                  </button>
                {/if}
                {#if steps.includes('decline')}
                  <button class="btn small no" disabled={busy} onclick={() => ((declining = r.id), (reason = ''))}>
                    Decline
                  </button>
                {/if}
                {#if steps.includes('pay')}
                  <button class="btn small" onclick={toPayments}>Pay it in Finance › Payments</button>
                {/if}
              </div>
            {/if}
            {#if declining === r.id}
              <form class="decline" onsubmit={(e) => (e.preventDefault(), act(r, 'decline'))}>
                <label class="stack">
                  Why is it declined?
                  <input bind:value={reason} maxlength="300" autocomplete="off" required />
                </label>
                <div class="buttons">
                  <button type="button" class="btn small" onclick={() => (declining = '')}>Cancel</button>
                  <button class="btn small no" disabled={busy || !reason.trim()}>Decline request</button>
                </div>
              </form>
            {/if}
            {#if error && (open === r.id || declining === r.id)}<p class="error" role="alert">{error}</p>{/if}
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
            {/if}
          </article>
        {/each}
      </details>
    {/if}
  {/each}

  {#if data.requests.length || isLeader(data.roles)}
    <details class="how">
      <summary>Who approves what</summary>
      <p class="muted foot">
        At or below {kwacha(data.rules.threshold)}, or a routine expense ({data.rules.routine.join(', ')}), a request
        goes straight to the Treasury. A Treasurer's own request needs another Treasurer; anything else needs {data
          .rules.eldersNeeded}
        {data.rules.eldersNeeded === 1 ? 'Elder' : 'Elders'}. Nobody approves their own request, and nothing is approved
        before the money is there.
      </p>
    </details>
  {/if}
  {#if isAdmin(data.roles)}
    <button class="btn small" onclick={openRules}>Approval rules…</button>
  {/if}
</section>

{#if asking}
  <Modal title="Raise a request" onclose={() => (asking = false)}>
    <form class="form" onsubmit={ask}>
      <label class="stack">
        What the money is for
        <input bind:value={purpose} maxlength="200" autocomplete="off" placeholder="Fuel for the genset" />
      </label>
      <div class="grid">
        <label>
          Amount (K) <input bind:value={amount} inputmode="decimal" autocomplete="off" placeholder="0.00" />
        </label>
        <label>
          Kind of expense
          <select bind:value={category} onchange={() => (ownKind = true)}>
            {#each data.rules.routine as c (c)}<option value={c}>{c} (routine)</option>{/each}
            <option value="Other">Other</option>
          </select>
        </label>
        <label>
          On behalf of (department or person)
          <input
            bind:value={department}
            maxlength="80"
            autocomplete="off"
            placeholder="Deacons"
            list="req-depts"
            oninput={() => (ownDept = true)}
          />
          <datalist id="req-depts">
            {#each data.departments as d (d)}<option value={d}></option>{/each}
          </datalist>
        </label>
        <label>Needed by <input type="date" bind:value={neededBy} min={today} /></label>
        {#if funds.length}
          <label>
            Category (for the accounts)
            <select bind:value={fund}>
              <option value="">—</option>
              {#each funds as f (f)}<option>{f}</option>{/each}
            </select>
          </label>
        {/if}
      </div>
      <p class="preview" data-testid="route-preview">
        {#if preview}
          {routeText(preview)}{#if decider && amt > free}
            It will wait, because only {kwacha(Math.max(0, free))} is free.{/if}
        {:else}
          Enter the amount to see who approves it.
        {/if}
      </p>
      <p class="muted">Raised by {data.myName}.</p>
      {#if askError}<p class="error" role="alert">{askError}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (asking = false)}>Cancel</button>
        <button class="btn btn-primary" disabled={busy}>Raise request</button>
      </div>
    </form>
  </Modal>
{/if}

{#if editRules}
  <Modal title="Approval rules" onclose={() => (editRules = null)}>
    <form class="form" onsubmit={saveRules}>
      <div class="grid">
        <label>
          Straight to the Treasury at or below (K)
          <input type="number" min="0" step="any" bind:value={editRules.threshold} />
        </label>
        <label>
          Elders needed to approve
          <input type="number" min="1" max="10" step="1" bind:value={editRules.eldersNeeded} />
        </label>
      </div>
      <label class="stack">
        Routine expenses that go straight to the Treasury (separate with commas)
        <input bind:value={editRules.routineText} autocomplete="off" />
      </label>
      <div class="grid">
        <label>
          Cash held when the app started keeping the money (K)
          <input type="number" min="0" step="any" bind:value={editRules.openingBalance} />
        </label>
        <label>From <input type="date" bind:value={editRules.openingDate} /></label>
      </div>
      <p class="muted">
        Cash in hand is this, plus the receipts and collections confirmed since that date, less what has been paid out.
      </p>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editRules = null)}>Cancel</button>
        <button class="btn btn-primary">Save rules</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .appr {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  /* A computer: the page in two balanced columns under its heading. */
  @media (min-width: 1100px) {
    .appr {
      max-width: var(--measure-wide);
      display: block;
      columns: 2;
      column-gap: 1rem;
    }
    .appr > :global(*) {
      break-inside: avoid;
      margin-bottom: 0.75rem;
    }
    .appr > .phead {
      column-span: all;
    }
  }
  .phead {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 1rem;
    padding: 0.8rem 0.9rem;
    display: grid;
    gap: 0.6rem;
  }
  .mine {
    margin: 0;
    flex: 1;
  }
  .ph-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 0.5rem;
  }
  .tile {
    border: 1px solid var(--c-border);
    border-radius: 0.6rem;
    padding: 0.5rem 0.7rem;
    background: var(--c-bg);
    display: grid;
  }
  .tile span {
    font-size: 0.75rem;
    color: var(--c-muted);
  }
  .tile b {
    font-size: 1.1rem;
    font-variant-numeric: tabular-nums;
  }
  .neg {
    color: var(--c-bad);
  }
  .sec {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 1rem;
    padding: 0.4rem 0.8rem 0.7rem;
  }
  .sec summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 0.3rem;
    cursor: pointer;
  }
  .how summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 600;
  }
  .none {
    margin: 0.5rem 0;
    text-align: center;
  }
  .empty {
    margin: 0.3rem 0;
  }
  .req {
    border-top: 1px solid var(--c-border);
    padding: 0.6rem 0;
    display: grid;
    gap: 0.35rem;
  }
  .head {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.15rem 0.6rem;
    width: 100%;
    border: 0;
    background: none;
    padding: 0;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .purpose {
    font-weight: 600;
  }
  .amt {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .meta {
    grid-column: 1 / -1;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .line {
    margin: 0;
    font-size: var(--text-sm);
  }
  .warn {
    margin: 0;
    padding: 0.4rem 0.6rem;
    border-radius: 0.5rem;
    font-size: var(--text-sm);
    background: color-mix(in srgb, var(--c-bad) 12%, var(--c-surface));
    color: var(--c-bad);
  }
  .against {
    display: grid;
    gap: 0.1rem;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .decline {
    display: grid;
    gap: 0.4rem;
  }
  .no {
    color: var(--c-bad);
  }
  .bought {
    margin: 0;
    padding: 0.4rem 0.7rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .preview {
    margin: 0;
    padding: 0.5rem 0.7rem;
    border-radius: 0.5rem;
    background: var(--c-accent);
    font-size: var(--text-sm);
  }
  .foot {
    font-size: var(--text-sm);
  }
  .error {
    margin: 0;
  }
</style>
