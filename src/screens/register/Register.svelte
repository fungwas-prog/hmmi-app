<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import type { RegisterData } from '../../lib/data/register.svelte';
  import { addDays, AWAY_ICONS, weekNum, weekStart } from '../../../shared/attendance';
  import { byFamily, missedNote, trendOf, TREND_LABEL, type Trend } from '../../../shared/register';
  import type { RegisterPerson } from '../../lib/data/register.svelte';

  let { data, today }: { data: RegisterData; today: string } = $props();

  const WEEK_CHOICES = [5, 8, 10, 13, 20];
  let slug = $state<string | null>(null);
  let n = $state(10);
  let offset = $state(0); // in weeks; 0 = ending this week
  let q = $state('');
  let view = $state<'name' | 'family'>('name');
  let toast = $state('');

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

  // The weeks so far, oldest first, for trends.
  const past = $derived(weeks.filter((w) => w <= thisWeek));
  const trend = (id: string): Trend | null => trendOf(past.map((w) => present(w, id)));
  const lastSeen = (id: string) => [...past].reverse().find((w) => present(w, id)) ?? null;
  const groups = $derived(byFamily(shown, data.families));
  const familyRate = (ps: RegisterPerson[]) => {
    const slots = ps.length * pastWeeks;
    return slots ? Math.round((ps.reduce((t, p) => t + came(p.id), 0) / slots) * 100) : 0;
  };

  // Weekly totals for the chart: active members present each week so far.
  const totals = $derived(past.map((w) => ({ w, n: activeMembers.filter((p) => present(w, p.id)).length })));
  const avg = $derived.by(() => {
    const a = totals.length ? totals.reduce((t, x) => t + x.n, 0) / totals.length : 0;
    return a < 10 ? Math.round(a * 10) / 10 : Math.round(a);
  });
  // Whole-church trend: the later half of the weeks against the earlier half, 10 points or more.
  const overall = $derived.by((): Trend | null => {
    if (totals.length < 4) return null;
    const half = Math.floor(totals.length / 2);
    const mean = (xs: { n: number }[]) => xs.reduce((t, x) => t + x.n, 0) / xs.length / peak;
    const diff = mean(totals.slice(-half)) - mean(totals.slice(0, half));
    return diff >= 0.1 ? 'up' : diff <= -0.1 ? 'down' : 'steady';
  });
  const peak = $derived(Math.max(1, activeMembers.length));
  let hover = $state<number | null>(null);

  async function ask(p: RegisterPerson) {
    await data.askVisit(p, missedNote(p.name, meeting.name, 3, lastSeen(p.id)));
    toast = `Sent to the visitation team: ${p.name}`;
    setTimeout(() => (toast = ''), 3000);
  }

  const fmt = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
</script>

{#snippet row(p: RegisterPerson)}
  {@const t = trend(p.id)}
  <tr>
    <th scope="row" class="nm" class:visitor={p.kind === 'visitor'} title={p.name}>{p.name}</th>
    {#each weeks as w (w)}
      {@const a = away(w, p.id)}
      {#if present(w, p.id)}
        <td class="y" class:cur={w === thisWeek} title="{p.name} came, week of {fmt(w)}">✓</td>
      {:else if a}
        <td class="ab" class:cur={w === thisWeek} title="{p.name}: {a}, week of {fmt(w)}">
          <Icon name={AWAY_ICONS[a]} size={16} />
        </td>
      {:else}
        <td class:cur={w === thisWeek}></td>
      {/if}
    {/each}
    <td class="total">{came(p.id)}/{pastWeeks}</td>
    <td class="tr t-{t}" title={t ? TREND_LABEL[t] : 'Not enough weeks'}>
      {t === 'up' ? '↗' : t === 'down' ? '↘' : t === 'steady' ? '→' : ''}
    </td>
  </tr>
{/snippet}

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

  {#if data.ready && totals.length > 1}
    <figure class="chart" aria-labelledby="chart-title">
      <figcaption id="chart-title">
        <b>Members at {meeting.name}</b>
        <span class="hint">
          Average {avg} of {activeMembers.length} ({Math.round((avg / peak) * 100)}%){overall
            ? ` · ${TREND_LABEL[overall]}`
            : ''}
        </span>
      </figcaption>
      <svg
        viewBox="0 0 {totals.length * 24} 80"
        preserveAspectRatio="none"
        role="img"
        aria-label="Members present each week"
      >
        <line x1="0" x2={totals.length * 24} y1={80 - (avg / peak) * 72} y2={80 - (avg / peak) * 72} class="avg" />
        {#each totals as t, i (t.w)}
          {@const h = (t.n / peak) * 72}
          <g role="presentation" onmouseenter={() => (hover = i)} onmouseleave={() => (hover = null)}>
            <rect x={i * 24} y="0" width="24" height="80" class="hit" />
            {#if t.n > 0}
              {@const r = Math.min(4, h)}
              <path
                class="bar"
                class:on={hover === i}
                d="M{i * 24 + 3},80 v{-(h - r)} q0,{-r} {r},{-r} h{18 - 2 * r} q{r},0 {r},{r} v{h - r} z"
              >
                <title>Week of {fmt(t.w)}: {t.n} of {activeMembers.length}</title>
              </path>
            {/if}
          </g>
        {/each}
      </svg>
      <div class="axis hint" aria-hidden="true">
        <span>{fmt(totals[0]!.w)}</span>
        <span>
          {hover !== null
            ? `Week of ${fmt(totals[hover]!.w)}: ${totals[hover]!.n}`
            : `This week: ${totals[totals.length - 1]!.n}`}
        </span>
        <span>{fmt(totals[totals.length - 1]!.w)}</span>
      </div>
    </figure>
  {/if}

  {#if missed.length}
    <details class="missed no-print">
      <summary>Missed the last 3 weeks ({missed.length})</summary>
      <p class="hint">
        Active members not at {meeting.name} in any of the last three weeks. Send them to the visitation team for a call or
        a visit.
      </p>
      <ul>
        {#each missed as p (p.id)}
          {@const seen = lastSeen(p.id)}
          <li data-testid="missed">
            <span>
              {p.name}
              <span class="hint">{seen ? `· last came ${fmt(seen)}` : `· not in the last ${pastWeeks} weeks`}</span>
            </span>
            {#if data.asked.has(p.id)}
              <span class="asked">✓ With the visitation team</span>
            {:else}
              <button class="btn small" onclick={() => ask(p)}>Ask visitation team</button>
            {/if}
          </li>
        {/each}
      </ul>
    </details>
  {/if}

  <div class="seg no-print" role="tablist" aria-label="Order">
    <button role="tab" aria-selected={view === 'name'} class:on={view === 'name'} onclick={() => (view = 'name')}>
      By name
    </button>
    <button role="tab" aria-selected={view === 'family'} class:on={view === 'family'} onclick={() => (view = 'family')}>
      By family
    </button>
  </div>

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
            <th></th>
          </tr>
          <tr class="totals">
            <th scope="row" class="nm">Attendance</th>
            {#each weeks as w (w)}
              <td class:cur={w === thisWeek} data-testid="week-total">
                {activeMembers.filter((p) => present(w, p.id)).length}/{activeMembers.length}
              </td>
            {/each}
            <td></td><td></td>
          </tr>
          <tr>
            <th scope="col" class="nm">Name</th>
            {#each weeks as w (w)}
              <th scope="col" class:cur={w === thisWeek} title="Week of {fmt(w)}">{weekNum(w)}</th>
            {/each}
            <th scope="col" class="total">Came</th>
            <th scope="col" class="tr">Trend</th>
          </tr>
        </thead>
        <tbody>
          {#if view === 'family'}
            {#each groups as g (g.id ?? '-')}
              <tr class="fam">
                <th scope="rowgroup" colspan={n + 3} class="nm">
                  {g.name} <span class="hint">· {g.people.length} · came {familyRate(g.people)}% of the time</span>
                </th>
              </tr>
              {#each g.people as p (p.id)}{@render row(p)}{/each}
            {/each}
          {:else}
            {#each shown as p (p.id)}{@render row(p)}{/each}
          {/if}
        </tbody>
      </table>
    </div>
    <p class="hint no-print">
      Each column is a week. ✓ means they came to {meeting.name} that week; an icon means they were marked away. The current
      week is outlined. Grey names are visitors. Scroll sideways on a small screen.
    </p>
  {/if}
</section>

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .chart {
    margin: 0 0 0.75rem;
    padding: 0.6rem 0.75rem;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .chart figcaption {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: baseline;
    margin-bottom: 0.3rem;
  }
  .chart svg {
    width: 100%;
    height: 6rem;
    display: block;
  }
  .bar {
    fill: var(--c-brand);
    opacity: 0.85;
  }
  .bar.on {
    opacity: 1;
  }
  .hit {
    fill: transparent;
  }
  .avg {
    stroke: var(--c-muted);
    stroke-width: 1;
    stroke-dasharray: 3 3;
    vector-effect: non-scaling-stroke;
  }
  .axis {
    display: flex;
    justify-content: space-between;
    margin-top: 0.2rem;
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    overflow: hidden;
    margin-bottom: 0.5rem;
  }
  .seg button {
    min-height: 40px;
    padding: 0 0.9rem;
    border: 0;
    background: var(--c-surface);
    color: var(--c-muted);
    font-weight: 600;
  }
  .seg button.on {
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .missed li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem;
    padding: 0.25rem 0;
  }
  .small {
    min-height: 40px;
    padding: 0 0.8rem;
  }
  .asked {
    color: var(--c-ok);
    font-size: var(--text-sm);
  }
  .fam th {
    text-align: left;
    background: var(--c-bg);
    font-weight: 700;
  }
  .tr {
    text-align: center;
    color: var(--c-muted);
  }
  .t-up {
    color: var(--c-ok);
  }
  .t-down {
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
  .register {
    max-width: var(--measure-wide);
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
