<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import { untrack } from 'svelte';
  import { churchDate, addDays } from '../../../shared/attendance';
  import { HOW, OUTCOME, whoToVisit, type How, type Outcome } from '../../../shared/visits';
  import type { CareData } from '../../lib/data/care.svelte';
  import type { Visit, VisitsData } from '../../lib/data/visits.svelte';
  import Modal from '../../lib/Modal.svelte';

  let { visits, care }: { visits: VisitsData; care: CareData } = $props();

  const today = churchDate(Date.now());
  const planned = $derived(visits.visits.filter((v) => v.status === 'planned'));
  const late = $derived(planned.filter((v) => v.date < today));
  const coming = $derived(planned.filter((v) => v.date >= today));
  const done = $derived(
    visits.visits
      .filter((v) => v.status === 'done' && (v.doneDate ?? v.date) >= addDays(today, -30))
      .sort((a, b) => (b.doneDate ?? '').localeCompare(a.doneDate ?? '')),
  );
  const toVisit = $derived(
    whoToVisit(
      visits.people,
      visits.marks,
      care.team
        .filter((r) => r.kind === 'visit' && r.status !== 'done')
        .map((r) => ({ id: r.id, personId: r.personId, name: r.name })),
      new Set(planned.map((v) => v.personId)),
      today,
    ),
  );

  // Plan
  let planning = $state<{ personId: string; name: string; reason: string; requestId?: string } | null>(null);
  let who = $state('');
  let how = $state<How>('home');
  let date = $state(today);
  let time = $state('');
  let reason = $state('');
  let pick = $state('');
  let planError = $state('');
  // Feedback
  let closing = $state<Visit | null>(null);
  let outcome = $state<Outcome>('visited');
  let doneDate = $state(today);
  let feedback = $state('');
  let followUp = $state('');
  let confirmCancel = $state('');
  let toast = $state('');

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 2500);
  }
  const short = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });

  function openPlan(p: { personId: string; name: string; reason: string; requestId?: string } | null) {
    planning = p ?? { personId: '', name: '', reason: '' };
    pick = p?.name ?? '';
    reason = p?.reason ?? '';
    who = untrack(() => care.myName());
    how = 'home';
    date = today;
    time = '';
    planError = '';
  }

  async function savePlan(e: SubmitEvent) {
    e.preventDefault();
    const person = planning?.personId
      ? { id: planning.personId, name: planning.name }
      : visits.people.find((p) => p.name === pick.trim());
    if (!person) return void (planError = 'Choose the person from the list');
    if (!who.trim()) return void (planError = 'Who will go (or call)?');
    await visits.plan({
      personId: person.id,
      name: person.name,
      how,
      date,
      time,
      who,
      reason,
      requestId: planning?.requestId ?? null,
    });
    // The request it answers is now being handled.
    const req = care.team.find((r) => r.id === planning?.requestId);
    if (req && req.status === 'open') await care.step(req, 'inprogress');
    planning = null;
    say(`${HOW[how].label} planned for ${short(date)}`);
  }

  function openDone(v: Visit) {
    closing = v;
    outcome = v.how === 'phone' || v.how === 'whatsapp' ? 'called' : 'visited';
    doneDate = today;
    feedback = '';
    followUp = '';
  }

  async function saveDone(e: SubmitEvent) {
    e.preventDefault();
    if (!closing) return;
    const v = closing;
    await visits.done(v, outcome, doneDate, feedback, followUp);
    // Feedback closes the visit request the visit came from.
    const req = care.team.find((r) => r.id === v.requestId);
    if (req && req.status !== 'done' && outcome !== 'not-reached')
      await care.step(req, 'done', feedback || `${OUTCOME[outcome]} ${short(doneDate)}`);
    closing = null;
    say(followUp ? `Saved. Follow-up planned for ${short(followUp)}` : 'Saved');
  }

  async function cancel(v: Visit) {
    if (confirmCancel !== v.id) return void (confirmCancel = v.id);
    confirmCancel = '';
    await visits.cancel(v);
    say('Cancelled');
  }

  const telOf = (v: Visit) => {
    const d = (visits.phoneOf(v.personId) ?? '').replace(/\D/g, '');
    return d.length >= 9 ? d.slice(-9) : null;
  };
</script>

{#snippet visitCard(v: Visit, isLate: boolean)}
  {@const tel = telOf(v)}
  <article class="visit" class:late={isLate} data-testid="visit">
    <div class="top">
      <b><Icon name={HOW[v.how].icon} size={18} /> {v.name}</b>
      <span class="muted">{short(v.date)}{v.time ? ` · ${v.time}` : ''} · {HOW[v.how].label} · {v.who}</span>
    </div>
    {#if v.reason}<p class="muted">{v.reason}</p>{/if}
    <div class="acts">
      {#if tel}
        <a class="btn small" href="tel:+260{tel}"><Icon name="call" size={18} /> Call</a>
        <a class="btn small" href="https://wa.me/260{tel}" target="_blank" rel="noopener">
          <Icon name="chat" size={18} /> WhatsApp
        </a>
      {/if}
      <button class="btn btn-primary small" onclick={() => openDone(v)}>✔ Done — record feedback</button>
      <button class="btn small" onclick={() => cancel(v)}>
        {confirmCancel === v.id ? 'Sure? Cancel it' : 'Cancel'}
      </button>
    </div>
  </article>
{/snippet}

<div class="visits">
  <div class="bar">
    <span class="grow"></span>
    <button class="btn btn-primary" onclick={() => openPlan(null)}>+ Plan a visit or call</button>
  </div>

  {#if late.length}
    <section class="panel warn" aria-labelledby="late-title">
      <h3 id="late-title">Waiting for feedback ({late.length})</h3>
      <p class="muted">The day has passed: tell the team how it went.</p>
      {#each late as v (v.id)}{@render visitCard(v, true)}{/each}
    </section>
  {/if}

  <section class="panel" aria-labelledby="plan-title">
    <h3 id="plan-title">Planned ({coming.length})</h3>
    {#each coming as v (v.id)}{@render visitCard(v, false)}{:else}<p class="muted">Nothing planned.</p>{/each}
  </section>

  <section class="panel" aria-labelledby="who-title">
    <h3 id="who-title">Who to visit ({toVisit.length})</h3>
    {#if !visits.ready}<p class="muted" aria-busy="true">Reading the roll…</p>{/if}
    {#each toVisit as t (t.personId)}
      <div class="row" data-testid="to-visit">
        <div>
          <b>{t.name}</b>
          <div class="muted">{t.reason}</div>
        </div>
        <button class="btn small" onclick={() => openPlan(t)}>Plan visit / call</button>
      </div>
    {:else}
      {#if visits.ready}<p class="muted">Nobody waiting for a visit.</p>{/if}
    {/each}
  </section>

  {#if done.length}
    <section class="panel" aria-labelledby="done-title">
      <h3 id="done-title">Done in the last month</h3>
      {#each done as v (v.id)}
        <div class="row">
          <div>
            <b><Icon name={HOW[v.how].icon} size={18} /> {v.name}</b> · {v.outcome ? OUTCOME[v.outcome] : 'Done'}
            {v.doneDate ? short(v.doneDate) : ''}
            {#if v.feedback}<div class="muted">↳ {v.feedback}</div>{/if}
          </div>
        </div>
      {/each}
    </section>
  {/if}
</div>

{#if planning}
  <Modal title="Plan a visit or call" onclose={() => (planning = null)}>
    <form class="form" onsubmit={savePlan}>
      {#if planning.personId}
        <p><b>{planning.name}</b>{planning.reason ? ` · ${planning.reason}` : ''}</p>
      {:else}
        <label class="stack">
          Who
          <input bind:value={pick} list="visit-people" autocomplete="off" placeholder="Start typing a name…" />
        </label>
        <datalist id="visit-people">
          {#each visits.people as p (p.id)}<option value={p.name}></option>{/each}
        </datalist>
        <label class="stack">Why (optional) <input bind:value={reason} maxlength="200" autocomplete="off" /></label>
      {/if}
      <div class="grid">
        <label>
          How
          <select bind:value={how}>
            {#each Object.entries(HOW) as [k, h] (k)}<option value={k}>{h.label}</option>{/each}
          </select>
        </label>
        <label>Date <input type="date" bind:value={date} min={today} required /></label>
        <label>Time <input type="time" bind:value={time} /></label>
      </div>
      <label class="stack">Who will go (or call) <input bind:value={who} maxlength="200" autocomplete="off" /></label>
      {#if planError}<p class="error" role="alert">{planError}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (planning = null)}>Cancel</button>
        <button class="btn btn-primary">Plan it</button>
      </div>
    </form>
  </Modal>
{/if}

{#if closing}
  <Modal title="How did it go? · {closing.name}" onclose={() => (closing = null)}>
    <form class="form" onsubmit={saveDone}>
      <div class="chips" role="radiogroup" aria-label="Outcome">
        {#each Object.entries(OUTCOME) as [k, label] (k)}
          <label class:on={outcome === k}><input type="radio" bind:group={outcome} value={k} /> {label}</label>
        {/each}
      </div>
      <div class="grid">
        <label>On <input type="date" bind:value={doneDate} max={today} /></label>
        <label>Follow up on (optional) <input type="date" bind:value={followUp} min={today} /></label>
      </div>
      <label class="stack">How it went <textarea bind:value={feedback} rows="3" maxlength="1000"></textarea></label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (closing = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .visits {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .bar {
    display: flex;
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
  .panel.warn {
    border-color: var(--c-bad);
  }
  .panel.warn h3 {
    color: var(--c-bad);
  }
  .panel h3 {
    margin: 0 0 0.25rem;
    font-size: var(--text-lg);
  }
  .visit,
  .row {
    padding: 0.5rem 0;
    border-top: 1px solid var(--c-border);
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: baseline;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.4rem;
  }
  .small {
    min-height: 40px;
    padding: 0 0.75rem;
    text-decoration: none;
    color: inherit;
  }
  .btn-primary.small {
    color: var(--c-brand-ink);
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0.15rem 0;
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
