<script lang="ts">
  import Empty from '../../lib/Empty.svelte';
  /** Pledges: money promised by a member, a family or a name; receipts count against them. */
  import { churchDate } from '../../../shared/attendance';
  import { shortDate } from '../../../shared/cards';
  import { incomeFunds, kwacha, parseAmount } from '../../../shared/finance';
  import type { Pledge } from '../../../shared/treasury';
  import type { FinanceData } from '../../lib/data/finance.svelte';
  import Modal from '../../lib/Modal.svelte';
  import PersonSearch from '../../lib/PersonSearch.svelte';

  let { data }: { data: FinanceData } = $props();
  const today = churchDate(Date.now());
  const funds = $derived(incomeFunds(data.funds));
  const open = $derived(data.pledges.filter((p) => p.status === 'open'));
  const closed = $derived(data.pledges.filter((p) => p.status === 'closed'));
  const got = (p: Pledge) => data.pledgeGot[p.id] ?? 0;
  const owed = $derived(open.reduce((a, p) => a + Math.max(0, p.amount - got(p)), 0));
  const projectTitle = (id: string | null) =>
    id ? (data.projects.find((p) => p.id === id)?.title ?? 'a project') : '';

  let adding = $state(false);
  let giver = $state('');
  let giverId = $state<string | null>(null);
  let picker = $state<PersonSearch>();
  let ambiguous = $state(false);
  let fund = $state('');
  let planId = $state('');
  let amount = $state('');
  let date = $state(today);
  let note = $state('');
  let error = $state('');
  let editing = $state<Pledge | null>(null);
  let editAmount = $state('');

  function startAdd() {
    giver = note = amount = planId = error = '';
    fund = funds[0] ?? '';
    date = today;
    adding = true;
  }
  async function add(e: SubmitEvent) {
    e.preventDefault();
    const amt = parseAmount(amount);
    if (!giver.trim()) return void (error = 'Who promised it?');
    if (!amt) return void (error = 'Enter the amount promised');
    if (ambiguous) {
      error = 'More than one person has that name: choose the right one from the list';
      picker?.focus();
      return;
    }
    const person = data.people.find((p) => p.id === giverId);
    await data.addPledge({
      giverName: giver,
      personId: person?.id ?? null,
      familyId: person?.familyId ?? null,
      fund,
      planId: planId || null,
      amount: amt,
      date,
      note,
    });
    adding = false;
  }
  async function saveAmount(e: SubmitEvent) {
    e.preventDefault();
    const amt = parseAmount(editAmount);
    if (!amt || !editing) return;
    await data.updatePledge(editing, { amount: amt });
    editing = null;
  }
  // Closing a pledge asks once more: a second tap on the same button.
  let sureClose = $state('');
</script>

<section class="panel" aria-labelledby="pl-open">
  <div class="head">
    <h3 id="pl-open">Open pledges: {open.length}{open.length ? ` · ${kwacha(owed)} still promised` : ''}</h3>
    <button class="btn btn-primary small" onclick={startAdd}>+ Pledge</button>
  </div>
  {#if !open.length}
    <Empty icon="finance" title="No pledges yet"><p>Record one when someone promises to give.</p></Empty>
  {/if}
  {#each open as p (p.id)}
    {@const g = got(p)}
    <article class="pl" data-testid="pledge">
      <div class="top">
        <b>{p.giverName}</b>
        <span class="tag" class:ok={g >= p.amount}>
          {g >= p.amount
            ? `Received ${kwacha(g)}`
            : g
              ? `${kwacha(g)} of ${kwacha(p.amount)} received`
              : `Promised ${kwacha(p.amount)}`}
        </span>
      </div>
      <p class="meta">{[p.fund, projectTitle(p.planId), shortDate(p.date), p.note].filter(Boolean).join(' · ')}</p>
      <div class="bar" aria-hidden="true"><span style="width: {Math.min(100, (g / p.amount) * 100)}%"></span></div>
      <div class="buttons">
        <button class="btn small" onclick={() => ((editing = p), (editAmount = String(p.amount)))}>
          Change amount
        </button>
        <button
          class="btn small"
          onclick={() => (sureClose === p.id ? data.updatePledge(p, { status: 'closed' }) : (sureClose = p.id))}
          onblur={() => (sureClose = '')}
        >
          {sureClose === p.id ? 'Sure? Close pledge' : 'Close pledge'}
        </button>
      </div>
    </article>
  {/each}
  <p class="muted">
    A receipt counts towards a pledge when it is recorded against it (in the receipt’s form) and confirmed by someone
    else. Close a pledge when no more is expected.
  </p>
</section>

{#if closed.length}
  <details class="panel">
    <summary><b>Closed pledges: {closed.length}</b></summary>
    {#each closed as p (p.id)}
      <article class="pl">
        <div class="top">
          <b>{p.giverName}</b><span class="tag">{kwacha(got(p))} of {kwacha(p.amount)}</span>
        </div>
        <p class="meta">{[p.fund, projectTitle(p.planId), shortDate(p.date)].filter(Boolean).join(' · ')}</p>
        <button class="btn small" onclick={() => data.updatePledge(p, { status: 'open' })}>Reopen</button>
      </article>
    {/each}
  </details>
{/if}

{#if adding}
  <Modal title="New pledge" onclose={() => (adding = false)}>
    <form class="form" onsubmit={add}>
      <PersonSearch
        bind:this={picker}
        id="pledge-giver"
        label="Who promised it (a member, or a name)"
        people={data.people}
        ready={data.ready}
        familyName={(f) => data.families.get(f)}
        bind:value={giver}
        bind:personId={giverId}
        bind:ambiguous
        visitorWord="a name only"
      />
      <div class="grid">
        <label>Amount promised (K) <input bind:value={amount} inputmode="decimal" autocomplete="off" /></label>
        <label>Date <input type="date" bind:value={date} max={today} /></label>
        <label>
          Category
          <select bind:value={fund}>
            {#each funds as f (f)}<option>{f}</option>{/each}
          </select>
        </label>
        {#if data.projects.length}
          <label>
            For a project (optional)
            <select bind:value={planId}>
              <option value="">— not for a project —</option>
              {#each data.projects as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
            </select>
          </label>
        {/if}
      </div>
      <label class="stack">Note (optional) <input bind:value={note} maxlength="300" autocomplete="off" /></label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (adding = false)}>Cancel</button>
        <button class="btn btn-primary">Save pledge</button>
      </div>
    </form>
  </Modal>
{/if}

{#if editing}
  <Modal title="Pledge: {editing.giverName}" onclose={() => (editing = null)}>
    <form class="form" onsubmit={saveAmount}>
      <label class="stack">Amount promised (K) <input bind:value={editAmount} inputmode="decimal" /></label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editing = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

<style>
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 0.75rem;
    padding: 0.6rem 0.8rem;
  }
  .panel summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .head h3 {
    margin: 0;
  }
  .pl {
    border-top: 1px solid var(--c-border);
    padding: 0.55rem 0;
    display: grid;
    gap: 0.3rem;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .tag {
    font-size: 0.78rem;
    font-weight: 600;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--c-wait) 15%, var(--c-surface));
    color: var(--c-wait);
  }
  .tag.ok {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .meta,
  .muted {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .bar {
    height: 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--c-muted) 18%, var(--c-surface));
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--c-ok);
  }
  .buttons {
    display: flex;
    gap: 0.4rem;
  }
  .error {
    color: var(--c-bad);
  }
  .small {
    min-height: 40px;
  }
</style>
