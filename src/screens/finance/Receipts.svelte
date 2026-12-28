<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import { addDays, churchDate, weekNum, weekStart } from '../../../shared/attendance';
  import { givingByGiver, kwacha, receiptText, summarize, twinsOf, type Entry } from '../../../shared/finance';
  import type { FinanceData } from '../../lib/data/finance.svelte';
  import { confirmIdentity, secondsSinceSignIn } from '../../lib/auth';
  import Modal from '../../lib/Modal.svelte';
  import ReceiptDialog from './ReceiptDialog.svelte';
  import CollectionDialog from './CollectionDialog.svelte';
  import { whatsApp } from '../../../shared/messages';

  let { data, uid }: { data: FinanceData; uid: string } = $props();

  const today = churchDate(Date.now());
  // Opened from the app's search: that receipt, in its week.
  const wanted = JSON.parse(sessionStorage.getItem('hmmi:open-receipt') ?? 'null') as {
    id: string;
    date: string;
  } | null;
  sessionStorage.removeItem('hmmi:open-receipt');
  const showWanted = (el: HTMLElement, id: string) => {
    if (id === wanted?.id) el.scrollIntoView({ block: 'center' });
  };
  let offset = $state(
    wanted ? Math.round((Date.parse(weekStart(wanted.date)) - Date.parse(weekStart(today))) / (7 * 86_400_000)) : 0,
  );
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
  // Recorded but not yet confirmed by a second person (the Overview does not count it yet).
  const waitingAmount = $derived(entries.filter((e) => e.status === 'pending').reduce((a, e) => a + e.amount, 0));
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
  // Everything still waiting that this Treasurer may review; and what is outside the week shown.
  const toReview = $derived(data.pending.filter((e) => e.createdBy !== uid).length);
  const elsewhere = $derived(data.pending.filter((e) => e.date < ws || e.date > we));
  const twins = (e: Entry) => twinsOf(e, [...data.pending, ...[...data.byYear.values()].flat()].filter(once));
  const once = (e: Entry, i: number, all: Entry[]) => all.findIndex((x) => x.id === e.id) === i;
  /** Those alike that this Treasurer may set aside when approving (not their own). */
  const doubles = (e: Entry) => twins(e).filter((id) => data.pending.some((x) => x.id === id && x.createdBy !== uid));
  let sure = $state('');
  async function approve(e: Entry) {
    if (twins(e).length && sure !== e.id) return void (sure = e.id);
    sure = '';
    await review(e, 'approved');
  }

  const short = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 3000);
  }

  /** Approving money needs the internet and a sign-in within the last 10 minutes. */
  async function review(e: Entry, status: 'approved' | 'rejected', note = '', doubles: string[] = []) {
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
      if (status === 'approved') await data.approve(e, doubles);
      else await data.review(e.id, uid, status, note);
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
    return whatsApp(phone ?? null, receiptText(e, who));
  }
</script>

{#snippet row(e: Entry)}
  {@const link = e.kind === 'receipt' && e.status !== 'rejected' ? sendLink(e) : null}
  <li class:void={e.status === 'rejected'} class:wanted={e.id === wanted?.id} data-testid="entry" use:showWanted={e.id}>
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
    {#if e.status === 'pending' && twins(e).length}
      <p class="twin" role="note">
        Looks the same as {twins(e).join(', ')}. If it is one amount entered twice, it is counted once.
      </p>
    {/if}
    <div class="state">
      {#if e.status === 'approved'}
        <span class="tag ok">
          ✓ Approved{e.reviewedName
            ? ` by ${e.reviewedName}, ${e.reviewedAs === 'elder' ? 'an Elder' : e.reviewedAs === 'witness' ? 'a witness' : 'Treasury'}`
            : ''}
        </span>
      {:else if e.status === 'rejected'}
        <span class="tag bad">Voided{e.reviewNote ? `: ${e.reviewNote}` : ''}</span>
      {:else if e.createdBy === uid}
        <span class="tag wait">Waiting to be confirmed</span>
        <!-- (A mistake seen straight away: whoever recorded it may void it while it still waits.) -->
        <button class="btn small btn-quiet" onclick={() => ((voiding = e), (voidReason = ''))}>Void my entry…</button>
      {:else}
        <span class="tag wait">Waiting for you</span>
        {#if doubles(e).length}
          <button
            class="btn small btn-primary"
            disabled={!!reviewing}
            onclick={() => review(e, 'approved', '', doubles(e))}
          >
            ✓ One amount entered twice: approve it once
          </button>
        {/if}
        <button class="btn small btn-tonal" disabled={reviewing === e.id} onclick={() => approve(e)}>
          {sure === e.id ? 'Not a double: approve it' : '✓ Approve'}
        </button>
        <button class="btn small btn-quiet" onclick={() => ((voiding = e), (voidReason = ''))}>Void…</button>
      {/if}
      {#if link}<a class="btn small btn-quiet" href={link} target="_blank" rel="noopener">
          <Icon name="chat" size={18} /> Receipt
        </a>{/if}
    </div>
  </li>
{/snippet}

<section class="finance" aria-label="Receipts">
  <div class="bar">
    <button class="btn" onclick={() => offset--} aria-label="Previous week"><Icon name="back" size={20} /></button>
    <span class="wk">Week {weekNum(ws)} · {short(ws)} – {short(we)}</span>
    <button class="btn" onclick={() => offset++} disabled={offset >= 0} aria-label="Next week">
      <Icon name="forward" size={20} />
    </button>
    {#if offset}<button class="btn" onclick={() => (offset = 0)}>This week</button>{/if}
    <span class="grow"></span>
    <button class="btn" onclick={() => (showYear = !showYear)} aria-pressed={showYear}>
      <Icon name="team" size={18} /> Giving by family / person
    </button>
    <button class="btn btn-primary fab" onclick={() => (form = 'receipt')}>+ Receipt</button>
    <button class="btn btn-primary" onclick={() => (form = 'collection')}>+ Collection</button>
  </div>

  {#if toReview}
    <p class="waiting" role="status">
      {toReview} entr{toReview === 1 ? 'y is' : 'ies are'} waiting to be confirmed.
    </p>
  {/if}
  {#if reviewError}<p class="error" role="alert">{reviewError}</p>{/if}

  {#if elsewhere.length}
    <section class="panel" data-testid="waiting-elsewhere">
      <h3>Waiting to be confirmed, from other weeks ({elsewhere.length})</h3>
      <ul class="entries">
        {#each elsewhere as e (e.id)}
          {@render row(e)}
        {/each}
      </ul>
    </section>
  {/if}

  {#if showYear}
    <section class="panel">
      <h3>
        Giving by family / person ·
        <select bind:value={year} aria-label="Year">
          {#each years as y (y)}<option>{y}</option>{/each}
        </select>
      </h3>
      {#if giving.length}
        <div class="scroll hscroll">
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
    <div class="kpi">
      <span>Recorded this week</span><b data-testid="income">{kwacha(sum.income)}</b>
      {#if waitingAmount}<small>{kwacha(waitingAmount)} of it not yet confirmed</small>{/if}
    </div>
    <div class="kpi"><span>Tithes</span><b>{kwacha(sum.tithes)}</b></div>
  </div>

  <section class="panel">
    <h3>By category</h3>
    {#if sum.byFund.length}
      <div class="scroll hscroll">
        <table>
          <thead>
            <tr><th>Category</th><th class="r">Total</th><th class="r">Receipts</th><th class="r">Collections</th></tr>
          </thead>
          <tbody>
            {#each sum.byFund as f (f.fund)}
              <tr>
                <td>{f.fund}</td>
                <td class="r"><b>{kwacha(f.receipts + f.collections)}</b></td>
                <td class="r">{kwacha(f.receipts)}</td>
                <td class="r">{kwacha(f.collections)}</td>
              </tr>
            {/each}
            <tr class="tot">
              <td>Total</td>
              <td class="r">{kwacha(sum.income)}</td>
              <td class="r">{kwacha(sum.receipts)}</td>
              <td class="r">{kwacha(sum.collections)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    {:else}
      <p class="muted">Nothing recorded for this week yet.</p>
    {/if}
  </section>

  <section class="panel">
    <h3>Entries this week ({entries.length})</h3>
    {#if entries.length}
      <ul class="entries">
        {#each entries as e (e.id)}
          {@render row(e)}
        {/each}
      </ul>
    {:else}
      <p class="muted">No entries.</p>
    {/if}
    <p class="muted">
      Entries are never deleted. A second Treasurer, an Elder, or someone named as counting or verifying a collection
      confirms each one; nobody confirms what they recorded. While an entry still waits, the Treasurer who recorded it
      or a second Treasurer may void it, with a reason; once confirmed it stays. Voided entries are not counted.
    </p>
  </section>
</section>

{#if form === 'receipt'}
  <ReceiptDialog {data} {uid} {today} onclose={() => ((form = ''), (offset = 0))} />
{:else if form === 'collection'}
  <CollectionDialog
    {data}
    {uid}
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
  .wanted {
    outline: 2px solid var(--c-brand);
    outline-offset: 2px;
  }
  .twin {
    margin: 0.3rem 0;
    padding: 0.45rem 0.6rem;
    border-radius: var(--radius);
    /* (From the look's own warning colour: readable in every look, light or dark.) */
    background: color-mix(in srgb, var(--c-wait) 18%, var(--c-surface));
    color: var(--c-text);
    font-size: var(--text-sm);
  }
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
    max-width: 36rem;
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
  .kpi small {
    color: var(--c-muted);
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
  @media (max-width: 480px) {
    table {
      font-size: var(--text-sm);
    }
    th,
    td {
      padding: 0.4rem 0.3rem;
    }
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
