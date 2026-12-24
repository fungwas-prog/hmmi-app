<script lang="ts">
  import { backTabs } from '../../lib/backTabs.svelte';
  import Empty from '../../lib/Empty.svelte';
  import Icon from '../../lib/Icon.svelte';
  import {
    CARE_FILTERS,
    CARE_KINDS,
    STATUS_LABEL,
    type CareFilter,
    type CareKind,
    type CareRequest,
  } from '../../../shared/care';
  import type { CareData } from '../../lib/data/care.svelte';
  import type { VisitsData } from '../../lib/data/visits.svelte';
  import Modal from '../../lib/Modal.svelte';
  import Visits from './Visits.svelte';

  let { data, visits = null }: { data: CareData; visits?: VisitsData | null } = $props();
  // Home's visit reminders open the Visits view.
  const asked = sessionStorage.getItem('hmmi:care-view');
  sessionStorage.removeItem('hmmi:care-view');
  let view = $state<'requests' | 'visits'>(asked === 'visits' ? 'visits' : 'requests');
  // The phone's Back returns to the tab one was on before.
  backTabs(
    () => view,
    (v) => (view = v),
  );

  let filter = $state<CareFilter>('open');
  let kindFilter = $state<CareKind | ''>('');
  let asking = $state(false);
  let kind = $state<CareKind>('prayer');
  let body = $state('');
  let confidential = $state(false);
  let askError = $state('');
  let notes = $state<Record<string, string>>({});
  let toast = $state('');

  const team = $derived(data.team.filter((r) => !kindFilter || r.kind === kindFilter));
  const shown = $derived(team.filter(CARE_FILTERS[filter]));
  const count = (f: CareFilter) => team.filter(CARE_FILTERS[f]).length;
  const LABEL: Record<CareFilter, string> = { open: 'Open', inprogress: 'In progress', done: 'Done', all: 'All' };

  const when = (ms: number) =>
    new Date(ms).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'Africa/Lusaka',
    });

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 2500);
  }

  async function ask(e: SubmitEvent) {
    e.preventDefault();
    if (!body.trim()) return void (askError = 'Say a little about what you need');
    await data.ask(kind, body, confidential);
    asking = false;
    body = '';
    confidential = false;
    say(`Sent. ${CARE_KINDS[kind].team}.`);
  }

  async function step(r: CareRequest, status: 'open' | 'inprogress' | 'done') {
    await data.step(r, status, notes[r.id] ?? '');
    say(status === 'inprogress' ? 'It is yours' : status === 'done' ? 'Marked done' : 'Reopened');
  }
</script>

<section class="care" class:two={data.kinds.length > 0 && view !== 'visits'} aria-labelledby="care-title">
  <h2 id="care-title" class="visually-hidden">Care</h2>

  {#if visits}
    <div class="segs" role="tablist" aria-label="Care">
      <button
        role="tab"
        aria-selected={view === 'requests'}
        class:on={view === 'requests'}
        onclick={() => (view = 'requests')}
      >
        <Icon name="care" size={18} /> Requests
      </button>
      <button
        role="tab"
        aria-selected={view === 'visits'}
        class:on={view === 'visits'}
        onclick={() => (view = 'visits')}
      >
        <Icon name="call" size={18} /> Visits &amp; calls
      </button>
    </div>
  {/if}

  {#if visits && view === 'visits'}
    <Visits {visits} care={data} />
  {:else}
    <div class="panel ask">
      <h3>How can we pray with you?</h3>
      <p>Send a prayer request, or ask for help or a visit. Only the team that handles it sees your request.</p>
      <button class="btn btn-primary" onclick={() => (asking = true)}>
        <Icon name="care" size={18} /> Ask for prayer, help or a visit
      </button>
    </div>

    <div class="team">
      {#if data.kinds.length}
        <div class="bar">
          <div class="chips" role="tablist" aria-label="Show">
            {#each Object.keys(LABEL) as CareFilter[] as f (f)}
              <button role="tab" aria-selected={filter === f} class:on={filter === f} onclick={() => (filter = f)}>
                {LABEL[f]} ({count(f)})
              </button>
            {/each}
          </div>
          {#if data.kinds.length > 1}
            <select bind:value={kindFilter} aria-label="Kind">
              <option value="">All kinds</option>
              {#each data.kinds as k (k)}<option value={k}>{CARE_KINDS[k].label}</option>{/each}
            </select>
          {/if}
        </div>
        <p class="muted">
          Your team sees: {data.kinds.map((k) => CARE_KINDS[k].label).join(' · ')}.
        </p>
        {#each shown as r (r.id)}
          <article class="req" data-testid="care-request">
            <div class="top">
              <b>{r.name ?? 'A member'}</b>
              <span class="tag"><Icon name={CARE_KINDS[r.kind].icon} size={16} /> {CARE_KINDS[r.kind].label}</span>
              {#if r.private}<span class="tag bad">Confidential</span>{/if}
              <span class="tag st {r.status}">{STATUS_LABEL[r.status]}</span>
            </div>
            <p class="body">{r.body}</p>
            <p class="muted">
              {when(r.createdAt)}{r.takenName
                ? ` · ${r.status === 'done' ? 'handled' : 'being handled'} by ${r.takenName}`
                : ''}
            </p>
            {#if r.doneNote}<p class="muted">↳ {r.doneNote}</p>{/if}
            <div class="acts">
              {#if r.status === 'open'}
                <button class="btn btn-primary" onclick={() => step(r, 'inprogress')}>I'll handle it</button>
              {/if}
              {#if r.status !== 'done'}
                <input
                  bind:value={notes[r.id]}
                  placeholder="What was done (optional)"
                  aria-label="What was done"
                  maxlength="500"
                />
                <!-- (One clear next step: taking it on first, finishing it once it is taken.) -->
                <button class="btn" class:btn-primary={r.status !== 'open'} onclick={() => step(r, 'done')}>
                  Mark done
                </button>
              {:else}
                <button class="btn" onclick={() => step(r, 'open')}>Reopen</button>
              {/if}
            </div>
          </article>
        {:else}
          <p class="muted">Nothing here.</p>
        {/each}
      {/if}
    </div>
    <section class="panel mine" aria-labelledby="mine-title">
      <h3 id="mine-title">My requests</h3>
      {#each data.mine as r (r.id)}
        <article class="mine" data-testid="my-request">
          <div class="top">
            <b><Icon name={CARE_KINDS[r.kind].icon} size={18} /> {CARE_KINDS[r.kind].label}</b>
            <span class="tag st {r.status}">{STATUS_LABEL[r.status]}</span>
          </div>
          <p class="body">{r.body}</p>
          <p class="muted">
            Sent {when(r.createdAt)}{r.name && r.personId !== '' && r.name !== data.myName()
              ? ` · for ${r.name}`
              : ''}{r.status === 'inprogress' && r.takenName ? ` · ${r.takenName} is handling it` : ''}
          </p>
          {#if r.doneNote}<p class="muted">↳ {r.doneNote}</p>{/if}
        </article>
      {:else}
        <Empty icon="care" title="Nothing yet"><p>Your requests and what happens to them will show here.</p></Empty>
      {/each}
    </section>
  {/if}
</section>

{#if asking}
  <Modal title="Ask for prayer, help or a visit" onclose={() => (asking = false)}>
    <form class="form" onsubmit={ask}>
      <div class="chips" role="radiogroup" aria-label="What is needed?">
        {#each Object.keys(CARE_KINDS) as CareKind[] as k (k)}
          <label class:on={kind === k}>
            <input type="radio" bind:group={kind} value={k} />
            <Icon name={CARE_KINDS[k].icon} size={18} />
            {CARE_KINDS[k].label}
          </label>
        {/each}
      </div>
      <p class="muted">{CARE_KINDS[kind].team}.</p>
      <label class="stack">
        Details
        <textarea bind:value={body} rows="4" maxlength="2000" oninput={() => (askError = '')}></textarea>
      </label>
      {#if kind === 'prayer'}
        <label class="check"><input type="checkbox" bind:checked={confidential} /> Confidential (Elders only)</label>
      {/if}
      {#if askError}<p class="error" role="alert">{askError}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (asking = false)}>Cancel</button>
        <button class="btn btn-primary">Send</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .care {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .team {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .team:empty {
    display: none;
  }
  /* A computer, for the team: asking and one's own requests on the left, the team's list on the right. */
  @media (min-width: 1100px) {
    .care.two {
      max-width: var(--measure-wide);
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
      grid-template-rows: auto auto 1fr;
      column-gap: 1rem;
      align-items: start;
    }
    .care.two > :global(.segs) {
      grid-column: 1 / -1;
    }
    .care.two > .ask,
    .care.two > .mine {
      grid-column: 1;
    }
    .care.two > .team {
      grid-column: 2;
      grid-row: 2 / span 2;
    }
  }
  .panel,
  .req {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.75rem 1rem;
  }
  .panel h3 {
    margin: 0 0 0.25rem;
    font-size: var(--text-lg);
  }
  .ask p {
    margin: 0 0 0.75rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .bar .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    flex: 1 1 18rem;
  }
  .bar .chips button {
    min-height: var(--tap);
    padding: 0 0.9rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-surface);
    cursor: pointer;
  }
  .bar .chips button.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    font-weight: 600;
  }
  select,
  .acts input {
    min-height: var(--tap);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-bg);
    padding: 0 0.5rem;
  }
  .acts input {
    flex: 1 1 12rem;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .body {
    margin: 0.4rem 0;
    white-space: pre-wrap;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
  .mine + .mine {
    border-top: 1px solid var(--c-border);
    margin-top: 0.5rem;
    padding-top: 0.5rem;
  }
  .tag {
    font-size: var(--text-sm);
    padding: 0.1rem 0.6rem;
    border-radius: 999px;
    background: var(--c-accent);
  }
  .tag.bad {
    background: none;
    border: 1px solid var(--c-bad);
    color: var(--c-bad);
  }
  .st.open {
    color: var(--c-wait);
    background: none;
    border: 1px solid currentColor;
  }
  .st.inprogress {
    color: var(--c-brand);
    background: none;
    border: 1px solid currentColor;
  }
  .st.done {
    color: var(--c-ok);
    background: none;
    border: 1px solid currentColor;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0.2rem 0;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--tap);
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  textarea {
    width: 100%;
  }
  .error {
    color: var(--c-bad);
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 40;
    padding: 0.6rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
</style>
