<script lang="ts">
  import type { RegisterData } from '../../lib/data/register.svelte';
  import { addDays, AWAY_ICONS, weekNum, weekStart } from '../../../shared/attendance';

  let { data, today }: { data: RegisterData; today: string } = $props();

  const WEEK_CHOICES = [5, 8, 10, 13, 20];
  let slug = $state<string | null>(null);
  let n = $state(10);
  let offset = $state(0); // in weeks; 0 = ending this week
  let q = $state('');

  const meeting = $derived(
    data.meetings.find((m) => m.slug === slug) ??
      data.meetings.find((m) => /sabbath/i.test(m.name)) ??
      data.meetings[0],
  );
  const thisWeek = $derived(weekStart(today));
  const endWeek = $derived(addDays(thisWeek, 7 * offset));
  const weeks = $derived(Array.from({ length: n }, (_, i) => addDays(endWeek, -7 * (n - 1 - i))));

  $effect(() => {
    data.watch(meeting.slug, weeks[0], addDays(weeks[weeks.length - 1], 6));
  });

  const activeMembers = $derived(data.people.filter((p) => p.kind === 'member' && p.active));
  const shown = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    return needle ? data.people.filter((p) => p.name.toLowerCase().includes(needle)) : data.people;
  });
  const years = $derived([...new Set(weeks.map((w) => addDays(w, 6).slice(0, 4)))].join('–'));
  const present = (w: string, id: string) => data.weeks.get(w)?.present.has(id) ?? false;
  const away = (w: string, id: string) => data.weeks.get(w)?.away.get(id);
  const came = (id: string) => weeks.filter((w) => w <= thisWeek && present(w, id)).length;
  const pastWeeks = $derived(weeks.filter((w) => w <= thisWeek).length);

  // Active members not present in any of the last three completed weeks (only when viewing up to now).
  const lastThree = $derived([1, 2, 3].map((i) => addDays(thisWeek, -7 * i)));
  const missed = $derived(offset === 0 ? activeMembers.filter((p) => lastThree.every((w) => !present(w, p.id))) : []);

  const fmt = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
</script>

<section class="register" aria-labelledby="reg-title">
  <h2 id="reg-title" class="visually-hidden">Register</h2>

  <div class="controls no-print">
    <label>
      <span class="visually-hidden">Meeting</span>
      <select value={meeting.slug} onchange={(e) => (slug = e.currentTarget.value)}>
        {#each data.meetings as m (m.slug)}<option value={m.slug}>{m.name}</option>{/each}
      </select>
    </label>
    <label>
      Weeks
      <select bind:value={n}>
        {#each WEEK_CHOICES as c (c)}<option value={c}>{c}</option>{/each}
      </select>
    </label>
    <div class="nav">
      <button class="btn" onclick={() => (offset -= n)} aria-label="Earlier weeks">◀</button>
      <button class="btn" onclick={() => (offset = 0)} disabled={offset === 0}>This week</button>
      <button
        class="btn"
        onclick={() => (offset = Math.min(0, offset + n))}
        disabled={offset === 0}
        aria-label="Later weeks"
      >
        ▶
      </button>
    </div>
    <button class="btn" onclick={() => window.print()}>Print or save as PDF</button>
  </div>

  <h3 class="print-only">
    {meeting.name} register, weeks of {fmt(weeks[0])} to {fmt(addDays(weeks[weeks.length - 1], 6))}
  </h3>

  {#if missed.length}
    <details class="missed no-print">
      <summary>Missed the last 3 weeks ({missed.length})</summary>
      <p class="hint">Active members not at {meeting.name} in any of the last three weeks. Worth a call or a visit.</p>
      <ul>
        {#each missed as p (p.id)}<li>{p.name}</li>{/each}
      </ul>
    </details>
  {/if}

  <label class="search no-print">
    <span class="visually-hidden">Search name</span>
    <input type="search" placeholder="Search name…" bind:value={q} autocomplete="off" />
  </label>

  {#if !data.ready}
    <p class="hint" aria-busy="true">Opening the Register…</p>
  {:else}
    <div class="scroll" tabindex="-1">
      <table>
        <caption class="visually-hidden">
          {meeting.name} attendance by week. ✓ came; an icon means away with that reason.
        </caption>
        <thead>
          <tr class="years">
            <th scope="col" class="nm"></th>
            <th colspan={n} scope="colgroup">Weeks in {years}</th>
            <th></th>
          </tr>
          <tr class="totals">
            <th scope="row" class="nm">Attendance</th>
            {#each weeks as w (w)}
              <td class:cur={w === thisWeek} data-testid="week-total">
                {activeMembers.filter((p) => present(w, p.id)).length}/{activeMembers.length}
              </td>
            {/each}
            <td></td>
          </tr>
          <tr>
            <th scope="col" class="nm">Name</th>
            {#each weeks as w (w)}
              <th scope="col" class:cur={w === thisWeek} title="Week of {fmt(w)}">{weekNum(w)}</th>
            {/each}
            <th scope="col" class="total">Came</th>
          </tr>
        </thead>
        <tbody>
          {#each shown as p (p.id)}
            <tr>
              <th scope="row" class="nm" class:visitor={p.kind === 'visitor'} title={p.name}>{p.name}</th>
              {#each weeks as w (w)}
                {@const a = away(w, p.id)}
                {#if present(w, p.id)}
                  <td class="y" class:cur={w === thisWeek} title="{p.name} came, week of {fmt(w)}">✓</td>
                {:else if a}
                  <td class="ab" class:cur={w === thisWeek} title="{p.name}: {a}, week of {fmt(w)}">{AWAY_ICONS[a]}</td>
                {:else}
                  <td class:cur={w === thisWeek}></td>
                {/if}
              {/each}
              <td class="total">{came(p.id)}/{pastWeeks}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="hint no-print">
      Each column is a week. ✓ means they came to {meeting.name} that week; an icon means they were marked away. The current
      week is outlined. Grey names are visitors. Scroll sideways on a small screen.
    </p>
  {/if}
</section>

<style>
  .register {
    max-width: 60rem;
    margin: 0 auto 5rem;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin-bottom: 0.75rem;
  }
  .controls label {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }
  .nav {
    display: inline-flex;
    gap: 0.25rem;
  }
  select,
  .search input {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .search input {
    width: 100%;
    margin-bottom: 0.75rem;
  }
  .missed {
    margin-bottom: 0.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-surface);
    border: 1px solid var(--c-wait);
  }
  .missed summary {
    min-height: var(--tap);
    display: flex;
    align-items: center;
    font-weight: 600;
    cursor: pointer;
  }
  .missed ul {
    columns: 2 12rem;
    margin: 0.5rem 0 0;
    padding-left: 1.2rem;
  }
  .scroll {
    overflow-x: auto;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  table {
    border-collapse: collapse;
    font-size: var(--text-sm);
    min-width: 100%;
  }
  th,
  td {
    padding: 0.35rem 0.4rem;
    text-align: center;
    border-bottom: 1px solid var(--c-border);
    white-space: nowrap;
  }
  .nm {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--c-surface);
    text-align: left;
    font-weight: 600;
    max-width: 11rem;
    overflow: hidden;
    text-overflow: ellipsis;
    border-right: 1px solid var(--c-border);
  }
  .nm.visitor {
    color: var(--c-muted);
    font-weight: 500;
  }
  .years th {
    text-align: left;
    color: var(--c-muted);
    font-weight: 500;
  }
  .totals td {
    font-weight: 600;
    color: var(--c-brand);
  }
  .cur {
    outline: 2px solid var(--c-brand);
    outline-offset: -2px;
  }
  .y {
    color: var(--c-ok);
    font-weight: 700;
  }
  .total {
    color: var(--c-muted);
    font-weight: 600;
  }
  .hint {
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .print-only {
    display: none;
  }
  @media print {
    .no-print {
      display: none !important;
    }
    .print-only {
      display: block;
    }
    .scroll {
      overflow: visible;
      border: 0;
    }
    .nm {
      position: static;
    }
  }
</style>
