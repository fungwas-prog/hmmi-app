<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from '../../lib/Modal.svelte';
  import Icon from '../../lib/Icon.svelte';
  import Attachments from '../../lib/Attachments.svelte';
  import { kwacha, parseAmount } from '../../../shared/finance';
  import {
    LINE_STATUS,
    MAX_TASK_DEPTH,
    lineWords,
    rollupNode,
    taskQuoted,
    type PlanTask,
    type TaskNode,
  } from '../../../shared/planner';

  let {
    node,
    trail,
    planTitle,
    today,
    eventDate,
    elder,
    canTasks,
    canBudget = false,
    isMine,
    canTick = false,
    uid,
    planId,
    request = '',
    asked = 0,
    who,
    short,
    onselect,
    onedit,
    onaddchild,
    ontoggle,
    onconfirm,
    onsaveleaf,
    onask,
    onremove,
    onclose,
  }: {
    node: TaskNode;
    trail: PlanTask[];
    planTitle: string;
    today: string;
    eventDate: string | null;
    elder: boolean;
    canTasks: boolean;
    canBudget?: boolean;
    isMine: boolean;
    /** May tick it done, confirm it and add notes (a moderator, on the programme's items). */
    canTick?: boolean;
    uid: string;
    planId: string;
    /** Where this item's request to the Treasury has got to, if one was made. */
    request?: string;
    /** What has been asked of the Treasury for it so far. */
    asked?: number;
    who: (t: PlanTask) => string;
    short: (d: string) => string;
    onselect: (id: string) => void;
    onedit: (t: PlanTask) => void;
    onaddchild: (parent: PlanTask) => void;
    ontoggle: (t: PlanTask) => void;
    onconfirm: (t: PlanTask) => void;
    onsaveleaf: (t: PlanTask, change: Record<string, unknown>, label: string) => Promise<void>;
    onask?: (t: PlanTask) => void;
    /** Remove it (and anything under it); asks for a second tap first. */
    onremove?: (t: PlanTask) => void;
    onclose: () => void;
  } = $props();

  const t = $derived(node.task);
  const r = $derived(rollupNode(node, { today, eventDate }));
  const canTouch = $derived(canTasks || isMine);
  const canMark = $derived(canTouch || canTick);
  const st = $derived(t.status ?? 'proposed');
  const words = $derived(t.hired ? { doing: 'Hiring', done: 'Hired', who: 'Who hires it' } : lineWords(t.title));

  // Local leaf inputs synced when switching nodes via drill-down.
  let notesText = $state('');
  let budgetText = $state('');
  let quoteText = $state('');
  let hiredFlag = $state(false);
  let spentText = $state('');
  let saving = $state(false);
  let showFiles = $state(false);
  let savedMsg = $state('');

  // Filled in when a different item is opened (not on every change to this one, which would
  // wipe what is being typed, and the 'saved' message, as soon as a save comes back).
  let filledFor = '';
  $effect(() => {
    const id = t.id;
    if (id === filledFor) return;
    filledFor = id;
    untrack(() => {
      notesText = t.notes ?? '';
      budgetText = t.budget ? String(t.budget) : '';
      quoteText = t.quote ?? '';
      hiredFlag = t.hired === true;
      spentText = t.spent != null ? String(t.spent) : t.budget ? String(t.budget) : '';
      savedMsg = '';
      showFiles = false;
    });
  });

  const healthLabel: Record<typeof r.health, string> = {
    'on-track': 'On track',
    attention: 'Needs attention',
    blocked: 'Blocked',
  };

  async function saveNotes(e: SubmitEvent) {
    e.preventDefault();
    saving = true;
    await onsaveleaf(t, { notes: notesText.trim().slice(0, 500) || null }, `Notes: ${t.title}`);
    saving = false;
    savedMsg = 'Notes saved.';
  }

  async function saveCost(e: SubmitEvent) {
    e.preventDefault();
    const amt = budgetText.trim() ? parseAmount(budgetText) : 0;
    if (amt === null) return;
    const q = quoteText.trim().slice(0, 300) || null;
    saving = true;
    await onsaveleaf(
      t,
      {
        budget: amt > 0 ? amt : null,
        quote: q,
        hired: hiredFlag,
        status: 'proposed',
        decidedBy: null,
      },
      `Cost: ${t.title}`,
    );
    saving = false;
    savedMsg = amt > 0 ? 'Price saved — waiting for the Elders.' : 'Saved.';
  }

  async function decide(next: 'approved' | 'rejected') {
    saving = true;
    await onsaveleaf(
      t,
      { status: next, decidedBy: next === 'approved' ? 'Elder' : null },
      `${next === 'approved' ? 'Approved' : 'Turned down'}: ${t.title}`,
    );
    saving = false;
    savedMsg = next === 'approved' ? 'Approved.' : 'Marked not approved.';
  }

  async function markBought(e: SubmitEvent) {
    e.preventDefault();
    const s = parseAmount(spentText);
    if (s === null) return;
    saving = true;
    await onsaveleaf(t, { status: 'bought', spent: s, done: true }, `${words.done}: ${t.title}`);
    saving = false;
    savedMsg = `Recorded ${words.done.toLowerCase()} (${kwacha(s)}).`;
  }
</script>

<Modal title={t.title} {onclose}>
  <div class="nc" data-testid="node-card">
    <nav class="crumbs" aria-label="Path">
      <span class="crumb-root">{planTitle}</span>
      {#each trail as anc (anc.id)}
        <span class="sep" aria-hidden="true">›</span>
        <button type="button" class="crumb" onclick={() => onselect(anc.id)}>{anc.title}</button>
      {/each}
    </nav>

    <div class="head-row">
      <span class="pill h-{r.health}">{healthLabel[r.health]}</span>
      {#if r.isSummary}
        <span class="pill">{r.pct}% done ({r.done}/{r.total})</span>
      {:else if t.done}
        <span class="pill ok">✓ Done</span>
      {:else if t.confirmed}
        <span class="pill ok">✓ Confirmed</span>
      {/if}
      {#if t.role === 'programme'}
        <span class="pill prog">Programme branch</span>
      {/if}
    </div>

    {#if who(t) || t.due || t.time || t.transport}
      <p class="muted meta">
        {[
          who(t) ? `Assigned: ${who(t)}` : null,
          t.time ? `Time ${t.time}` : null,
          t.due ? `Due ${short(t.due)}` : null,
          t.transport ? 'Transport needed' : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    {/if}

    {#if r.isSummary}
      <!-- Summary node (Subproject): 100% rolled up from leaf items -->
      <div class="bar-out" aria-hidden="true"><div class="bar-in" style="width: {r.pct}%"></div></div>
      <div class="kpis">
        <div><span class="muted">Estimated</span><b>{kwacha(r.est)}</b></div>
        <div><span class="muted">Approved</span><b>{kwacha(r.approved)}</b></div>
        <div><span class="muted">Spent</span><b>{kwacha(r.spent)}</b></div>
        <div>
          <span class="muted">Schedule</span>
          <b>
            {r.startDate
              ? `${short(r.startDate)}${r.endDate && r.endDate !== r.startDate ? ` – ${short(r.endDate)}` : ''}`
              : 'No dates'}
          </b>
        </div>
      </div>

      {#if r.blockers.length}
        <div class="blockers" data-testid="node-blockers">
          <h4>Needs attention</h4>
          <ul>
            {#each r.blockers as b (b.kind)}
              <li>
                <span>{b.label}{b.amount ? ` (${kwacha(b.amount)})` : ''}</span>
                {#if b.taskIds[0]}
                  <button type="button" class="link-btn" onclick={() => onselect(b.taskIds[0]!)}>Open ›</button>
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      <div class="children">
        <div class="sec-head">
          <h4>Sub-items ({node.children.length})</h4>
          {#if canTasks && node.depth < MAX_TASK_DEPTH - 1}
            <button type="button" class="btn small" onclick={() => onaddchild(t)}>+ Sub-item</button>
          {/if}
        </div>
        <ul>
          {#each node.children as c (c.task.id)}
            {@const cr = rollupNode(c, { today, eventDate })}
            <li>
              <button type="button" class="child-row" onclick={() => onselect(c.task.id)}>
                <span class="c-main">
                  <span class="dot h-{cr.health}" aria-hidden="true"></span>
                  <b>{c.task.title}</b>
                </span>
                <span class="muted c-meta">
                  {cr.isSummary ? `${cr.pct}%` : c.task.done ? '✓ Done' : c.task.confirmed ? '✓ Ready' : 'Open'}{cr.est
                    ? ` · ${kwacha(cr.est)}`
                    : ''}
                  ›
                </span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {:else}
      <!-- Leaf node (lowest level): simplified mobile controls for assigned person -->
      {#if canMark}
        <div class="quick-acts">
          <button type="button" class="btn" class:btn-primary={t.done} onclick={() => ontoggle(t)}>
            {t.done ? '✓ Done' : 'Mark done'}
          </button>
          <button type="button" class="btn" class:btn-ok={t.confirmed} onclick={() => onconfirm(t)}>
            {t.confirmed ? '✓ Confirmed' : 'Confirm ready'}
          </button>
        </div>
      {/if}

      {#if canMark}
        <form class="sec" onsubmit={saveNotes}>
          <label class="stack">
            Team notes
            <textarea
              bind:value={notesText}
              maxlength="500"
              rows="2"
              placeholder="Progress, who stood in, or handover notes…"></textarea>
          </label>
          <div class="row-end">
            <button class="btn small" disabled={saving}>Save notes</button>
          </div>
        </form>
      {:else if t.notes}
        <p class="note-view">{t.notes}</p>
      {/if}

      <!-- Leaf only: the price (which is the quote), the Elders' approval, the Treasury, what it cost -->
      <details class="cost-box" open={Boolean(t.budget && t.budget > 0) || Boolean(t.quote) || st !== 'proposed'}>
        <summary>
          <span>Price</span>
          <span class="muted">
            {t.budget ? `${kwacha(t.budget)} · ${st === 'bought' ? words.done : LINE_STATUS[st]}` : 'No price yet'}
          </span>
        </summary>
        {#if t.quote && !(canTouch && st !== 'bought')}<p class="muted">From: {t.quote}</p>{/if}

        {#if canTouch && st !== 'bought'}
          <form class="sec" onsubmit={saveCost}>
            <div class="two">
              <label class="stack">
                Price quoted (K)
                <input bind:value={budgetText} inputmode="decimal" placeholder="0" autocomplete="off" />
              </label>
              <label class="check">
                <input type="checkbox" bind:checked={hiredFlag} /> Hired (not bought)
              </label>
            </div>
            <label class="stack">
              Where from (optional)
              <input
                bind:value={quoteText}
                maxlength="300"
                placeholder="e.g. Solwezi Hardware · checked by Br. Jones"
                autocomplete="off"
              />
            </label>
            <div class="row-end">
              <button class="btn small" disabled={saving}>Save price</button>
            </div>
          </form>
        {/if}

        {#if elder && (t.budget ?? 0) > 0 && st === 'proposed'}
          <div class="elder-row">
            {#if taskQuoted(t)}
              <button type="button" class="btn btn-primary small" disabled={saving} onclick={() => decide('approved')}>
                ✓ Approve {kwacha(t.budget ?? 0)}
              </button>
              <button type="button" class="btn small" disabled={saving} onclick={() => decide('rejected')}>
                Turn down
              </button>
            {/if}
          </div>
        {/if}

        {#if canTouch && st === 'approved'}
          <form class="sec" onsubmit={markBought}>
            <label class="stack">
              Actual cost spent (K)
              <input bind:value={spentText} inputmode="decimal" required autocomplete="off" />
            </label>
            <div class="row-end">
              <button class="btn btn-primary small" disabled={saving}>✓ Mark {words.done.toLowerCase()}</button>
            </div>
          </form>
        {/if}

        {#if st === 'approved' && onask && (canBudget || isMine)}
          <div class="row-end">
            <button type="button" class="btn small" onclick={() => onask(t)}>
              <Icon name="cash" size={16} /> Ask the Treasury
            </button>
          </div>
        {/if}
        {#if asked > 0 || t.requestId}
          <p class="muted" data-testid="item-request">
            {asked > 0 ? `Asked of the Treasury ${kwacha(asked)}` : 'Asked of the Treasury'}{t.requestId
              ? ` · ${t.requestId}${request ? ` (${request})` : ''}`
              : ''}
          </p>
        {/if}

        {#if st === 'bought' && t.spent != null}
          <p class="ok-line">✓ {words.done} · Spent {kwacha(t.spent)}</p>
        {/if}

        <button type="button" class="btn small" aria-expanded={showFiles} onclick={() => (showFiles = !showFiles)}>
          <Icon name="attach" size={16} /> Quote and receipts
        </button>
        {#if showFiles}
          <Attachments
            {uid}
            collectionPath="plans/{planId}/tasks/{t.id}/files"
            storagePrefix="plans/{planId}/{t.id}"
            canAdd={canTasks || isMine}
            labels={['Quotation', 'Receipt', 'Photo of what was bought', 'Other']}
            title="Quote and receipts"
          />
        {/if}
      </details>
    {/if}

    {#if savedMsg}<p class="status-ok" role="status">{savedMsg}</p>{/if}

    <div class="foot">
      {#if canTasks}
        <button type="button" class="btn small" onclick={() => onedit(t)}>
          <Icon name="edit" size={16} /> Edit details
        </button>
        {#if !r.isSummary && node.depth < MAX_TASK_DEPTH - 1}
          <button type="button" class="btn small" onclick={() => onaddchild(t)}>+ Sub-item</button>
        {/if}
        {#if onremove && (elder || st === 'proposed')}
          <button type="button" class="btn small danger" onclick={() => onremove(t)} aria-label="Remove {t.title}">
            ✕ Remove
          </button>
        {/if}
      {/if}
      <button type="button" class="btn small" onclick={onclose}>Close</button>
    </div>
  </div>
</Modal>

<style>
  .nc {
    display: grid;
    gap: 0.75rem;
  }
  .crumbs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .crumb {
    border: 0;
    background: none;
    padding: 0;
    color: var(--c-brand);
    font-weight: 600;
    cursor: pointer;
    text-decoration: underline;
  }
  .head-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    padding: 0.14rem 0.55rem;
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 600;
    background: var(--c-bg);
    color: var(--c-muted);
  }
  .pill.h-on-track,
  .pill.ok {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .pill.h-attention {
    background: color-mix(in srgb, var(--c-wait) 15%, var(--c-surface));
    color: var(--c-wait);
  }
  .pill.h-blocked {
    background: color-mix(in srgb, var(--c-bad) 14%, var(--c-surface));
    color: var(--c-bad);
  }
  .pill.prog {
    background: var(--c-accent);
    color: var(--c-brand);
  }
  .meta {
    margin: 0;
    font-size: var(--text-sm);
  }
  .bar-out {
    height: 8px;
    border-radius: 999px;
    background: var(--c-bg);
    overflow: hidden;
  }
  .bar-in {
    height: 100%;
    background: var(--c-ok);
    border-radius: 999px;
  }
  .kpis {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }
  .kpis > div {
    padding: 0.45rem 0.6rem;
    border-radius: var(--radius);
    background: var(--c-bg);
    display: grid;
    gap: 0.1rem;
  }
  .kpis span {
    font-size: 0.78rem;
  }
  .kpis b {
    font-variant-numeric: tabular-nums;
  }
  .blockers {
    padding: 0.55rem 0.7rem;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--c-wait) 10%, var(--c-surface));
    border: 1px solid color-mix(in srgb, var(--c-wait) 35%, var(--c-border));
  }
  .blockers h4,
  .children h4 {
    margin: 0 0 0.35rem;
    font-size: var(--text-sm);
  }
  .blockers ul,
  .children ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.3rem;
  }
  .blockers li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    font-size: var(--text-sm);
  }
  .link-btn {
    border: 0;
    background: none;
    color: var(--c-brand);
    font-weight: 700;
    cursor: pointer;
    min-height: 36px;
    padding: 0 0.25rem;
  }
  .sec-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.35rem;
  }
  .child-row {
    width: 100%;
    min-height: 44px;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    text-align: left;
    cursor: pointer;
  }
  .c-main {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .dot {
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 999px;
    flex: none;
  }
  .dot.h-on-track {
    background: var(--c-ok);
  }
  .dot.h-attention {
    background: var(--c-wait);
  }
  .dot.h-blocked {
    background: var(--c-bad);
  }
  .quick-acts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }
  .btn-ok {
    border-color: var(--c-ok);
    background: var(--c-ok-bg);
    color: var(--c-ok);
    font-weight: 600;
  }
  .sec {
    display: grid;
    gap: 0.5rem;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.5rem;
    align-items: end;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 44px;
    font-size: var(--text-sm);
  }
  .danger {
    color: var(--c-bad);
  }
  .cost-box {
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.55rem 0.7rem;
    background: var(--c-bg);
  }
  .cost-box[open] {
    display: grid;
    gap: 0.6rem;
  }
  /* A label above its box (notes, price, where from). */
  .stack {
    display: grid;
    gap: 0.3rem;
  }
  .stack textarea,
  .stack input {
    width: 100%;
    box-sizing: border-box;
  }
  .cost-box summary {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 36px;
    font-weight: 600;
    cursor: pointer;
  }
  .elder-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.5rem;
  }
  .row-end {
    display: flex;
    justify-content: flex-end;
  }
  .ok-line,
  .status-ok {
    margin: 0.25rem 0 0;
    color: var(--c-ok);
    font-weight: 600;
    font-size: var(--text-sm);
  }
  .note-view {
    margin: 0;
    white-space: pre-wrap;
    font-size: var(--text-sm);
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding-top: 0.4rem;
    border-top: 1px solid var(--c-border);
  }
  .muted {
    color: var(--c-muted);
  }
</style>
