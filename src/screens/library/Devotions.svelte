<script lang="ts">
  import Loading from '../../lib/Loading.svelte';
  import Icon from '../../lib/Icon.svelte';
  /**
   * Devotions (as in Version 55): the theme of the month and each day's reading,
   * devotion and prayer points. Elders set the theme, plan a month's readings one line
   * per day, and write a day's devotion. Everyone reads; days ahead are for Elders only.
   */
  import { onDestroy } from 'svelte';
  import {
    collection,
    deleteDoc,
    doc,
    documentId,
    onSnapshot,
    query,
    where,
    type Unsubscribe,
  } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import Readings from '../../lib/Readings.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { addMonth, monthDays, planFromLines } from '../../../shared/library';
  import { isElder, type Role } from '../../../shared/roles';
  import type { Ref } from '../../../shared/bible';

  let { uid, roles, onbible }: { uid: string; roles: Role[]; onbible: (r: Ref) => void } = $props();

  interface Day {
    date: string;
    scripture: string | null;
    title: string | null;
    body: string | null;
    prayer: string | null;
    /** Published from someone's writing, with its formatting. */
    html?: string | null;
    author?: string | null;
  }
  interface Theme {
    title: string;
    scripture: string | null;
    body: string | null;
    html?: string | null;
    author?: string | null;
  }

  const today = churchDate(Date.now());
  const PLAN_HINT = ['Psalm 1', 'Psalm 2', 'Proverbs 1-2', '…'].join('\n');
  const elder = $derived(isElder(roles));
  let month = $state(today.slice(0, 7));
  let days = $state<Day[]>([]);
  let theme = $state<Theme | null>(null);
  let ready = $state(false);
  let planning = $state(false);
  let planText = $state('');
  let editing = $state<Day | null>(null);
  let themeEdit = $state<Theme | null>(null);
  let toast = $state('');
  let sure = $state('');
  let stops: Unsubscribe[] = [];

  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  const monthName = (m: string) =>
    new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const long = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
  const shown = $derived(
    days
      .filter((d) => elder || d.date <= today)
      .filter((d) => d.scripture || d.title || d.body || d.prayer)
      .sort((a, b) => b.date.localeCompare(a.date)),
  );

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 2500);
  }

  $effect(() => {
    const m = month;
    stops.forEach((x) => x());
    stops = [];
    ready = false;
    void getDb().then((db) => {
      if (m !== month) return;
      const ds = monthDays(m);
      stops.push(
        onSnapshot(
          query(collection(db, 'devotions'), where(documentId(), '>=', ds[0]!), where(documentId(), '<=', ds.at(-1)!)),
          (snap) => {
            days = snap.docs.map((d) => ({
              date: d.id,
              scripture: s(d.get('scripture')),
              title: s(d.get('title')),
              body: s(d.get('body')),
              prayer: s(d.get('prayer')),
              html: s(d.get('html')),
              author: s(d.get('author')),
            }));
            ready = true;
          },
          () => (ready = true),
        ),
        onSnapshot(
          doc(db, 'devotionThemes', m),
          (d) =>
            (theme = d.exists()
              ? {
                  title: String(d.get('title') ?? ''),
                  scripture: s(d.get('scripture')),
                  body: s(d.get('body')),
                  html: s(d.get('html')),
                  author: s(d.get('author')),
                }
              : null),
          () => {},
        ),
      );
    });
  });
  onDestroy(() => stops.forEach((x) => x()));

  async function saveDay(d: Day, label: string) {
    const sync = await syncFor(uid);
    await sync.submit({
      path: `devotions/${d.date}`,
      data: {
        date: d.date,
        scripture: d.scripture?.trim().slice(0, 200) || null,
        title: d.title?.trim().slice(0, 200) || null,
        body: d.body?.trim().slice(0, 6000) || null,
        prayer: d.prayer?.trim().slice(0, 2000) || null,
      },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label,
    });
  }

  function openPlan() {
    planText = monthDays(month)
      .map((d) => days.find((x) => x.date === d)?.scripture ?? '')
      .join('\n')
      .replace(/\n+$/, '');
    planning = true;
  }
  async function savePlan() {
    const plan = planFromLines(month, planText);
    for (const p of plan) {
      const had = days.find((d) => d.date === p.date);
      if (had?.scripture === p.scripture) continue;
      await saveDay(
        {
          date: p.date,
          scripture: p.scripture,
          title: had?.title ?? null,
          body: had?.body ?? null,
          prayer: had?.prayer ?? null,
        },
        `Reading for ${p.date}`,
      );
    }
    planning = false;
    say(`${plan.length} days planned`);
  }

  function openDay(date: string) {
    editing = { ...(days.find((d) => d.date === date) ?? { date, scripture: '', title: '', body: '', prayer: '' }) };
  }
  async function submitDay(e: SubmitEvent) {
    e.preventDefault();
    if (!editing) return;
    await saveDay(editing, `Devotion for ${editing.date}`);
    editing = null;
    say('Saved');
  }
  async function removeDay(d: Day) {
    if (sure !== d.date) {
      sure = d.date;
      return say('Tap Remove again to delete it');
    }
    sure = '';
    await deleteDoc(doc(await getDb(), 'devotions', d.date));
    say('Removed');
  }

  async function submitTheme(e: SubmitEvent) {
    e.preventDefault();
    if (!themeEdit?.title.trim()) return;
    const sync = await syncFor(uid);
    await sync.submit({
      path: `devotionThemes/${month}`,
      data: {
        month,
        title: themeEdit.title.trim().slice(0, 200),
        scripture: themeEdit.scripture?.trim().slice(0, 200) || null,
        body: themeEdit.body?.trim().slice(0, 2000) || null,
      },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Theme for ${month}`,
    });
    themeEdit = null;
    say('Theme saved');
  }
</script>

<div class="dev">
  <div class="bar">
    <button class="btn" onclick={() => (month = addMonth(month, -1))} aria-label="Previous month">
      <Icon name="back" size={20} />
    </button>
    <b class="month">{monthName(month)}</b>
    <button
      class="btn"
      onclick={() => (month = addMonth(month, 1))}
      disabled={!elder && month >= today.slice(0, 7)}
      aria-label="Next month"
    >
      <Icon name="forward" size={20} />
    </button>
    {#if elder}
      <span class="grow"></span>
      <button class="btn" onclick={openPlan}><Icon name="calendar" size={18} /> Plan the readings</button>
      <button class="btn btn-primary" onclick={() => openDay(month === today.slice(0, 7) ? today : `${month}-01`)}>
        + Day
      </button>
    {/if}
  </div>

  {#if theme}
    <section class="theme" aria-label="Theme for the month">
      <span>Theme for {monthName(month)}</span>
      <b>{theme.title}</b>
      {#if theme.scripture}<div><Readings text={theme.scripture} {onbible} /></div>{/if}
      {#if theme.html}
        {#await import('../../lib/editor/DocEditor.svelte') then { default: DocEditor }}
          <DocEditor content={theme.html} editable={false} compact />
        {/await}
      {:else if theme.body}<p>{theme.body}</p>{/if}
      {#if theme.author}<p class="muted">By {theme.author}</p>{/if}
      {#if elder}<button class="link" onclick={() => (themeEdit = { ...theme! })}>
          <Icon name="edit" size={16} /> Edit theme
        </button>{/if}
    </section>
  {:else if elder}
    <button class="btn" onclick={() => (themeEdit = { title: '', scripture: '', body: '' })}>
      ＋ Set the theme for {monthName(month)}
    </button>
  {/if}

  {#if !ready}
    <Loading label="Opening…" />
  {:else if !shown.length}
    <p class="muted">
      {elder
        ? 'Nothing yet for this month. Tap “Plan the readings” to enter a chapter for every day, or “+ Day” for one devotion.'
        : 'No devotions for this month yet.'}
    </p>
  {/if}
  {#each shown as d (d.date)}
    <article class="day" class:today={d.date === today} data-testid="devotion">
      <p class="muted">
        <b>{long(d.date)}</b>
        {#if d.date === today}<span class="tag">Today</span>{:else if d.date > today}<span class="tag">
            Planned
          </span>{/if}
      </p>
      {#if d.scripture}<p>Read: <Readings text={d.scripture} {onbible} /></p>{/if}
      {#if d.html}
        {#if d.title}<h3>{d.title}</h3>{/if}
        <!-- Published from someone's writing: shown with its formatting. -->
        {#await import('../../lib/editor/DocEditor.svelte') then { default: DocEditor }}
          <DocEditor content={d.html} editable={false} compact />
        {/await}
      {:else}
        {#if d.title}<h3>{d.title}</h3>{/if}
        {#if d.body}<p class="body">{d.body}</p>{/if}
      {/if}
      {#if d.author}<p class="muted">By {d.author}</p>{/if}
      {#if d.prayer}<p><b>Prayer points</b></p>
        <p class="body">{d.prayer}</p>{/if}
      {#if elder}
        <div class="acts">
          <button class="btn small" onclick={() => openDay(d.date)}><Icon name="edit" size={18} /> Edit</button>
          <button class="btn small no" onclick={() => removeDay(d)}>
            {sure === d.date ? 'Sure? Remove' : 'Remove'}
          </button>
        </div>
      {/if}
    </article>
  {/each}
</div>

{#if planning}
  <Modal title="Reading plan · {monthName(month)}" onclose={() => (planning = false)}>
    <form
      class="form"
      onsubmit={(e) => {
        e.preventDefault();
        void savePlan();
      }}
    >
      <p class="muted">
        One line per day, starting with the 1st. Leave a line empty to skip a day. Devotions already written are kept.
      </p>
      <label class="stack">
        Readings
        <textarea bind:value={planText} rows="14" placeholder={PLAN_HINT}></textarea>
      </label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (planning = false)}>Cancel</button>
        <button class="btn btn-primary">Save plan</button>
      </div>
    </form>
  </Modal>
{/if}

{#if editing}
  <Modal title="Reading and devotion" onclose={() => (editing = null)}>
    <form class="form" onsubmit={submitDay}>
      <label class="stack">
        Day <input type="date" bind:value={editing.date} min="{month}-01" max={monthDays(month).at(-1)} required />
      </label>
      <label class="stack">
        Reading <input bind:value={editing.scripture} maxlength="200" placeholder="e.g. Psalm 23" />
      </label>
      <label class="stack">Title <input bind:value={editing.title} maxlength="200" /></label>
      <label class="stack">Devotion <textarea bind:value={editing.body} rows="7" maxlength="6000"></textarea></label>
      <label class="stack">
        Prayer points <textarea bind:value={editing.prayer} rows="3" maxlength="2000"></textarea>
      </label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editing = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if themeEdit}
  <Modal title="Theme for {monthName(month)}" onclose={() => (themeEdit = null)}>
    <form class="form" onsubmit={submitTheme}>
      <label class="stack">Theme <input bind:value={themeEdit.title} maxlength="200" required /></label>
      <label class="stack">Scripture <input bind:value={themeEdit.scripture} maxlength="200" /></label>
      <label class="stack">About it <textarea bind:value={themeEdit.body} rows="3" maxlength="2000"></textarea></label>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (themeEdit = null)}>Cancel</button>
        <button class="btn btn-primary">Save theme</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .dev {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.6rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .month {
    min-width: 9rem;
    text-align: center;
  }
  .grow {
    flex: 1;
  }
  .theme {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-left: 4px solid var(--c-brand);
    border-radius: var(--radius);
    padding: 0.6rem 1rem;
  }
  .theme span {
    display: block;
    font-size: var(--text-sm);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--c-muted);
  }
  .theme b {
    display: block;
    font-size: var(--text-lg);
  }
  .day {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.6rem 1rem;
  }
  .day.today {
    border-color: var(--c-brand);
    box-shadow: 0 0 0 2px var(--c-brand);
  }
  .day h3 {
    margin: 0.3rem 0;
    font-size: var(--text-lg);
  }
  .day p {
    margin: 0.25rem 0;
  }
  .body {
    white-space: pre-wrap;
  }
  .tag {
    margin-left: 0.4rem;
    font-size: var(--text-sm);
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: var(--c-accent);
  }
  .acts {
    display: flex;
    gap: 0.5rem;
    margin-top: 0.4rem;
  }
  .small {
    min-height: 40px;
    padding: 0 0.9rem;
  }
  .no {
    color: var(--c-bad);
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    padding: 0.3rem 0;
    cursor: pointer;
  }
  textarea {
    width: 100%;
    font: inherit;
    padding: 0.5rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0;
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
