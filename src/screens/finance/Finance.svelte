<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import { addDays, churchDate, weekNum, weekStart } from '../../../shared/attendance';
  import { givingByGiver, kwacha, receiptText, summarize, type Entry } from '../../../shared/finance';
  import type { FinanceData } from '../../lib/data/finance.svelte';
  import { confirmIdentity, secondsSinceSignIn } from '../../lib/auth';
  import Modal from '../../lib/Modal.svelte';
  import ReceiptDialog from './ReceiptDialog.svelte';
  import CollectionDialog from './CollectionDialog.svelte';
  import { whatsAppTo } from './remember';

  let { data, uid }: { data: FinanceData; uid: string } = $props();

  const today = churchDate(Date.now());
  let offset = $state(0);
  const ws = $derived(addDays(weekStart(today), 7 * offset));
  const we = $derived(addDays(ws, 6));
  let showYear = $state(false);
  let year = $state(today.slice(0, 4));
  let form = $state<'' | 'receipt' | 'collection'>('');
  let toast = $state('');
  let voiding = $state<Entry | null>(null);
  let voidReason = $state('');
  let reviewing = $state('');
  let reviewError = $state('');

  $effect(() => {
    data.watchYears([...new Set([ws.slice(0, 4), we.slice(0, 4), year])]);
  });

  const entries = $derived(data.between(ws, we));
  const sum = $derived(summarize(entries));
  const paid = $derived(data.paidBetween(ws, we));
  const spent = $derived(Math.round(paid.reduce((t, r) => t + r.amount, 0) * 100) / 100);
  const net = $derived(Math.round((sum.income - spent) * 100) / 100);
  const giving = $derived(
    showYear
      ? givingByGiver(data.between(`${year}-01-01`, `${year}-12-31`), {
          person: data.personName,
          family: data.familyName,
        })
      : [],
  );
  const years = $derived(
    [...new Set([today.slice(0, 4), ...[...data.byYear.keys()].filter((y) => data.byYear.get(y)?.length)])]
      .sort()
      .reverse(),
  );
  // Everything still waiting, in any loaded week, that this Treasurer may review.
  const toReview = $derived(
    [...data.byYear.values()].flat().filter((e) => e.status === 'pending' && e.createdBy !== uid).length,
  );

  const short = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 3000);
  }

  /** Approving money needs the internet and a sign-in within the last 10 minutes. */
  async function review(e: Entry, status: 'approved' | 'rejected', note = '') {
    reviewError = '';
    if (!navigator.onLine) {
      reviewError = 'Approving needs the internet. Try again when you are online.';
      return false;
    }
    reviewing = e.id;
    try {
      if ((await secondsSinceSignIn()) > 540) {
        say('Choose your Google account to confirm it is you.');
        await confirmIdentity();
      }
      await data.review(e.id, uid, status, note);
      say(status === 'approved' ? `${e.id} approved` : `${e.id} voided`);
      return true;
    } catch (err) {
      reviewError = `Could not save the review: ${(err as Error).message}`;
      return false;
    } finally {
      reviewing = '';
    }
  }

  async function confirmVoid(ev: SubmitEvent) {
    ev.preventDefault();
    if (!voiding || !voidReason.trim()) return;
    if (await review(voiding, 'rejected', voidReason)) voiding = null;
  }

  function sendLink(e: Entry): string | null {
    const who = data.who(e);
    const phone =
      (e.personId && data.people.find((p) => p.id === e.personId)?.phone) ||
      (e.asFamily && e.familyId ? data.people.find((p) => p.familyId === e.familyId && p.phone)?.phone : null);
    return whatsAppTo(phone ?? null, receiptText(e, who));
  }
</script>

<section class="finance" aria-labelledby="fin-title">
  <h2 id="fin-title" class="visually-hidden">Finance</h2>
  <div class="bar">
    <button class="btn" onclick={() => offset--} aria-label="Previous week">◀</button>
    <span class="wk">Week {weekNum(ws)} · {short(ws)} – {short(we)}</span>
    <button class="btn" onclick={() => offset++} disabled={offset >= 0} aria-label="Next week">▶</button>
    {#if offset}<button class="btn" onclick={() => (offset = 0)}>This week</button>{/if}
    <span class="grow"></span>
    <button class="btn" onclick={() => (showYear = !showYear)} aria-pressed={showYear}>
      <Icon name="team" size={18} /> Giving by family / person
    </button>
    <button class="btn btn-primary" onclick={() => (form = 'receipt')}>+ Receipt</button>
    <button class="btn btn-primary" onclick={() => (form = 'collection')}>+ Collection</button>
  </div>

  {#if toReview}
    <p class="waiting" role="status">
      {toReview} entr{toReview === 1 ? 'y is' : 'ies are'} waiting for a second Treasurer to approve.
    </p>
  {/if}
  {#if reviewError}<p class="error" role="alert">{reviewError}</p>{/if}

  {#if showYear}
    <section class="panel">
      <h3>
        Giving by family / person ·
        <select bind:value={year} aria-label="Year">
          {#each years as y (y)}<option>{y}</option>{/each}
        </select>
      </h3>
      {#if giving.length}
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Giver</th><th class="r">Tithes</th><th class="r">Other giving</th><th class="r">Total</th><th
                  class="r"
                >
                  Receipts
                </th>
              </tr>
            </thead>
            <tbody>
              {#each giving as g (g.key)}
                <tr>
                  <td>
                    {#if g.isFamily}<Icon name="team" size={16} />
                    {/if}{g.name}
                  </td>
                  <td class="r">{kwacha(g.tithes)}</td>
                  <td class="r">{kwacha(g.other)}</td>
                  <td class="r"><b>{kwacha(g.tithes + g.other)}</b></td>
                  <td class="r">{g.receipts}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {:else}
        <p class="muted">No receipts in {year}.</p>
      {/if}
      <p class="muted">Voided entries are left out. A family's gifts count once, for the whole family.</p>
    </section>
  {/if}

  <div class="kpis">
    <div class="kpi"><span>Total income</span><b data-testid="income">{kwacha(sum.income)}</b></div>
    <div class="kpi"><span>Tithes</span><b>{kwacha(sum.tithes)}</b></div>
    <div class="kpi"><span>Expenses paid</span><b data-testid="spent">{kwacha(spent)}</b></div>
    <div class="kpi">
      <span>Net</span><b data-testid="net" class:neg={net < 0} class:pos={net > 0}>{kwacha(net)}</b>
    </div>
  </div>

  <section class="panel">
    <h3>By category</h3>
    {#if sum.byFund.length}
      <div class="scroll">
        <table>
          <thead>
            <tr><th>Category</th><th class="r">Receipts</th><th class="r">Collections</th><th class="r">Total</th></tr>
          </thead>
          <tbody>
            {#each sum.byFund as f (f.fund)}
              <tr>
                <td>{f.fund}</td>
                <td class="r">{kwacha(f.receipts)}</td>
                <td class="r">{kwacha(f.collections)}</td>
                <td class="r">{kwacha(f.receipts + f.collections)}</td>
              </tr>
            {/each}
            <tr class="tot">
              <td>Total</td>
              <td class="r">{kwacha(sum.receipts)}</td>
              <td class="r">{kwacha(sum.collections)}</td>
              <td class="r">{kwacha(sum.income)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    {:else}
      <p class="muted">Nothing recorded for this week yet.</p>
    {/if}
  </section>

  {#if paid.length}
    <section class="panel">
      <h3>Expenses paid this week ({paid.length})</h3>
      <ul class="entries">
        {#each paid as r (r.id)}
          <li>
            <div class="main"><span class="who">{r.purpose}</span><span class="amt">{kwacha(r.amount)}</span></div>
            <div class="sub">
              {short(r.paidDate ?? r.date)} · {r.id} · {r.department ?? 'No department'}{r.fund ? ` · ${r.fund}` : ''} · {r.paidMethod}
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section class="panel">
    <h3>Entries this week ({entries.length})</h3>
    {#if entries.length}
      <ul class="entries">
        {#each entries as e (e.id)}
          {@const link = e.kind === 'receipt' && e.status !== 'rejected' ? sendLink(e) : null}
          <li class:void={e.status === 'rejected'} data-testid="entry">
            <div class="main">
              <span class="who">
                {#if e.asFamily}<Icon name="team" size={16} />
                {/if}{data.who(e)}
              </span>
              <span class="amt">{kwacha(e.amount)}</span>
            </div>
            <div class="sub">
              {short(e.date)} · {e.id} · {e.fund} · {e.method}{e.reference ? ` · ${e.reference}` : ''}{e.planId
                ? ` · for ${data.projectTitle(e.planId) ?? 'a project'}`
                : ''}
              {#if e.kind === 'collection'}· counted by {e.countedBy ?? '—'}, verified by {e.verifiedBy ?? '—'}{/if}
              {#if e.note}· {e.note}{/if}
            </div>
            <div class="state">
              {#if e.status === 'approved'}
                <span class="tag ok">✓ Approved</span>
              {:else if e.status === 'rejected'}
                <span class="tag bad">Voided{e.reviewNote ? `: ${e.reviewNote}` : ''}</span>
              {:else if e.createdBy === uid}
                <span class="tag wait">Waiting for a second Treasurer</span>
              {:else}
                <span class="tag wait">Waiting for you</span>
                <button class="btn small" disabled={reviewing === e.id} onclick={() => review(e, 'approved')}>
                  ✓ Approve
                </button>
                <button class="btn small" onclick={() => ((voiding = e), (voidReason = ''))}>Void…</button>
              {/if}
              {#if link}<a class="btn small" href={link} target="_blank" rel="noopener">
                  <Icon name="chat" size={18} /> Receipt
                </a>{/if}
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">No entries.</p>
    {/if}
    <p class="muted">
      Entries are never deleted. A second Treasurer approves each one, or voids it with a reason; voided entries are not
      counted.
    </p>
  </section>
</section>

{#if form === 'receipt'}
  <ReceiptDialog {data} {today} onclose={() => ((form = ''), (offset = 0))} />
{:else if form === 'collection'}
  <CollectionDialog
    {data}
    {today}
    onclose={(msg) => {
      form = '';
      offset = 0;
      if (msg) say(msg);
    }}
  />
{/if}

{#if voiding}
  <Modal title="Void {voiding.id}" onclose={() => (voiding = null)}>
    <form class="form" onsubmit={confirmVoid}>
      <p>{data.who(voiding)} · {kwacha(voiding.amount)} · {voiding.fund}</p>
      <label class="stack">
        Why is it void? (for example: entered twice, wrong amount — enter it again correctly)
        <input bind:value={voidReason} maxlength="300" required autocomplete="off" />
      </label>
      {#if reviewError}<p class="error" role="alert">{reviewError}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (voiding = null)}>Cancel</button>
        <button class="btn btn-primary" disabled={!voidReason.trim() || reviewing === voiding.id}>Void it</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .finance {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    /* minmax(0, …): wide tables scroll inside their card instead of widening the page. */
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .wk {
    font-weight: 600;
  }
  .grow {
    flex: 1;
  }
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.75rem 1rem;
  }
  .panel h3 {
    margin: 0 0 0.5rem;
    font-size: var(--text-lg);
  }
  .kpis {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  }
  .kpi {
    display: grid;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.5rem 0.75rem;
  }
  .kpi span {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .kpi b {
    font-size: var(--text-lg);
  }
  .kpi b.neg {
    color: var(--c-bad);
  }
  .kpi b.pos {
    color: var(--c-ok);
  }
  .scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid var(--c-border);
    text-align: left;
    white-space: nowrap;
  }
  .r {
    text-align: right;
  }
  .tot td {
    font-weight: 700;
  }
  .entries {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .entries li {
    padding: 0.6rem 0;
    border-bottom: 1px solid var(--c-border);
  }
  .entries li.void .who,
  .entries li.void .amt {
    text-decoration: line-through;
    color: var(--c-muted);
  }
  .main {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    font-weight: 600;
  }
  .sub {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .state {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.35rem;
  }
  .tag {
    font-size: var(--text-sm);
    padding: 0.15rem 0.6rem;
    border-radius: 999px;
    border: 1px solid currentColor;
  }
  .tag.ok {
    color: var(--c-ok);
  }
  .tag.wait {
    color: var(--c-wait);
  }
  .tag.bad {
    color: var(--c-bad);
  }
  .small {
    padding: 0 0.75rem;
    text-decoration: none;
    color: inherit;
  }
  .waiting {
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    border: 1px solid var(--c-wait);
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
