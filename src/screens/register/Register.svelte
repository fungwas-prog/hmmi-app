<script lang="ts">
  import { showDate } from '../../../shared/dates';
  import Loading from '../../lib/Loading.svelte';
  import { flushSync, onDestroy } from 'svelte';
  import Icon from '../../lib/Icon.svelte';
  import type { RegisterData } from '../../lib/data/register.svelte';
  import { addDays, AWAY_ICONS, takesAttendance, weekNum, weekStart } from '../../../shared/attendance';
  import { matchesName } from '../../../shared/people';
  import { awayIn, awayOn, type Away } from '../../../shared/away';
  import { loadAway } from '../../lib/data/away';
  import { meetingDay, byFamily, missedNote, trendOf, TREND_LABEL, type Trend } from '../../../shared/register';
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
      data.activities.find((m) => m.slug === slug) ??
      data.meetings.find((m) => /sabbath/i.test(m.name)) ??
      data.meetings[0],
  );
  const thisWeek = $derived(weekStart(today));
  const endWeek = $derived(addDays(thisWeek, 7 * offset));
  /** Opens on the latest weeks (they are at the right), each time the weeks shown change. */
  function latest(el: HTMLElement, _weeks: string[]) {
    const go = () => requestAnimationFrame(() => (el.scrollLeft = el.scrollWidth));
    go();
    return { update: go };
  }
  const weeks = $derived(Array.from({ length: n }, (_, i) => addDays(endWeek, -7 * (n - 1 - i))));

  $effect(() => {
    data.watch(meeting.slug, weeks[0], addDays(weeks[weeks.length - 1], 6));
  });

  const activeMembers = $derived(data.people.filter((p) => p.kind === 'member' && p.active));
  const shown = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    return needle ? data.people.filter((p) => matchesName(p, needle)) : data.people;
  });
  const years = $derived([...new Set(weeks.map((w) => addDays(w, 6).slice(0, 4)))].join('–'));
  const present = (w: string, id: string) => data.weeks.get(w)?.present.has(id) ?? false;
  const away = (w: string, id: string) => data.weeks.get(w)?.away.get(id);
  // Only weeks when attendance was taken count: a week with nothing recorded (no
  // service, or nobody took the register) is nobody's absence.
  const recorded = (w: string) => data.weeks.has(w);
  const held = $derived(weeks.filter((w) => w <= thisWeek && recorded(w)));
  const came = (id: string) => held.filter((w) => present(w, id)).length;
  const pastWeeks = $derived(held.length);
  const unrecorded = $derived(weeks.filter((w) => w < thisWeek && !recorded(w)));

  // Active members not present in any of the last three weeks with a register (only when viewing up to now).
  const lastThree = $derived(held.filter((w) => w < thisWeek).slice(-3));
  // Who has said they are away ("I'm away", in the Planner): a week they were travelling is
  // shown as that, and they are not put down as having missed.
  let awayAll = $state<Record<string, Away[]>>({});
  void loadAway().then((a) => (awayAll = a));
  const said = (w: string, id: string) => awayIn(awayAll[id], w, addDays(w, 6));
  const missedAll = $derived(
    offset === 0 && lastThree.length === 3
      ? activeMembers.filter((p) => lastThree.every((w) => !present(w, p.id)))
      : [],
  );
  const missed = $derived(missedAll.filter((p) => !awayOn(awayAll[p.id], today)));

  // The weeks so far, oldest first, for trends (weeks with a register only).
  const past = $derived(weeks.filter((w) => w <= thisWeek));
  const trend = (id: string): Trend | null => trendOf(held.map((w) => present(w, id)));
  // Visitors who came each week (the totals count members).
  const visitorsIn = (w: string) => data.people.filter((p) => p.kind === 'visitor' && present(w, p.id)).length;
  const lastSeen = (id: string) => [...past].reverse().find((w) => present(w, id)) ?? null;
  const groups = $derived(byFamily(shown, data.families));
  const familyRate = (ps: RegisterPerson[]) => {
    const slots = ps.length * pastWeeks;
    return slots ? Math.round((ps.reduce((t, p) => t + came(p.id), 0) / slots) * 100) : 0;
  };

  // Weekly totals for the chart: active members present each week so far.
  const totals = $derived(past.map((w) => ({ w, n: activeMembers.filter((p) => present(w, p.id)).length })));
  const heldTotals = $derived(totals.filter((t) => recorded(t.w)));
  const avg = $derived.by(() => {
    const a = heldTotals.length ? heldTotals.reduce((t, x) => t + x.n, 0) / heldTotals.length : 0;
    return a < 10 ? Math.round(a * 10) / 10 : Math.round(a);
  });
  // Whole-church trend: the later half of the weeks against the earlier half, 10 points or more.
  const overall = $derived.by((): Trend | null => {
    if (heldTotals.length < 4) return null;
    const half = Math.floor(heldTotals.length / 2);
    const mean = (xs: { n: number }[]) => xs.reduce((t, x) => t + x.n, 0) / xs.length / peak;
    const diff = mean(heldTotals.slice(-half)) - mean(heldTotals.slice(0, half));
    return diff >= 0.1 ? 'up' : diff <= -0.1 ? 'down' : 'steady';
  });
  const peak = $derived(Math.max(1, activeMembers.length));
  // Scale the chart to the highest recorded week so week-to-week changes are easy to see.
  const chartHigh = $derived(Math.max(0, ...totals.map((t) => t.n)));
  const chartMax = $derived(Math.max(1, Math.ceil(chartHigh * 1.15)));
  const trendPts = $derived(
    totals.map((t, i) => ({ x: i * 24 + 12, y: 84 - (t.n / chartMax) * 72, n: t.n, i })).filter((p) => p.n > 0),
  );
  const trendPath = $derived(
    trendPts.length > 1 ? trendPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x},${p.y.toFixed(1)}`).join(' ') : '',
  );
  let hover = $state<number | null>(null);

  const narrowQuery = matchMedia('(max-width: 640px)');
  let narrow = $state(narrowQuery.matches);
  let insights = $state(false);
  const onNarrow = () => (narrow = narrowQuery.matches);
  narrowQuery.addEventListener('change', onNarrow);
  onDestroy(() => narrowQuery.removeEventListener('change', onNarrow));

  async function ask(p: RegisterPerson) {
    await data.askVisit(p, missedNote(p.name, meeting.name, 3, lastSeen(p.id)));
    toast = `Sent to the visitation team: ${p.name}`;
    setTimeout(() => (toast = ''), 3000);
  }

  const fmt = (d: string) => showDate(d);
  // A week's column carries the day the meeting is held in it (the Sabbath, 26 Dec), not the
  // Sunday the week began on; a meeting held on several days, or any day, keeps the week's start.
  // (An event held once is shown on its own day: the crossover on 31 Dec.)
  const on = (w: string) => fmt(meeting.days.length === 1 ? meetingDay(w, meeting.days) : data.weeks.get(w)?.date || w);
  const when = $derived(meeting.days.length === 1 || [...data.weeks.values()].every((m) => m.date) ? '' : 'week of ');
</script>

{#snippet row(p: RegisterPerson)}
  {@const t = trend(p.id)}
  {@const c = came(p.id)}
  <tr>
    <th scope="row" class="nm" class:visitor={p.kind === 'visitor'} title={p.name}>
      <span class="nm-in">
        <span class="nm-text">
          {p.name}{#if p.knownAs && p.knownAs !== p.name}<span class="known"> · {p.knownAs}</span>{/if}
        </span>{#if p.kind === 'visitor'}<span class="v-tag" aria-hidden="true"> Visitor </span>{/if}
      </span>
    </th>
    {#each weeks as w (w)}
      {@const a = away(w, p.id)}
      {#if present(w, p.id)}
        <td class="y" class:cur={w === thisWeek} title="{p.name} came, {when}{on(w)}">
          <span class="mark-ok">✓</span>
        </td>
      {:else if a}
        <td class="ab" class:cur={w === thisWeek} title="{p.name}: {a}, {when}{on(w)}">
          <span class="mark-ab"><Icon name={AWAY_ICONS[a] ?? 'notes'} size={15} /></span>
        </td>
      {:else if said(w, p.id)}
        <td class="ab said" class:cur={w === thisWeek} title="{p.name} said they would be away, {when}{on(w)}">
          <span class="mark-ab"><Icon name="travel" size={15} /></span>
        </td>
      {:else}
        <td class:cur={w === thisWeek}></td>
      {/if}
    {/each}
    <td class="total">
      <span class="came-pill" class:hi={pastWeeks > 0 && c * 2 >= pastWeeks} class:zero={c === 0}>
        {c}/{pastWeeks}
      </span>
    </td>
    <td class="tr" title={t ? TREND_LABEL[t] : 'Not enough weeks'}>
      {#if t}
        <span class="tr-pill t-{t}">{t === 'up' ? '↗' : t === 'down' ? '↘' : '→'}</span>
      {/if}
    </td>
  </tr>
{/snippet}

{#snippet notices()}
  {#if data.ready && totals.length > 1}
    {@const avgY = 84 - (avg / chartMax) * 72}
    <figure class="chart" aria-labelledby="chart-title">
      <figcaption id="chart-title">
        <b>Members at {meeting.name}</b>
        <span class="chart-stats">
          <span class="stat-pill">Avg {avg}/{activeMembers.length} ({Math.round((avg / peak) * 100)}%)</span>
          {#if chartHigh > 0}<span class="stat-pill">Peak {chartHigh}</span>{/if}
          {#if overall}
            <span class="stat-pill t-{overall}">{TREND_LABEL[overall]}</span>
          {/if}
        </span>
      </figcaption>
      <div class="chart-wrap">
        <svg
          viewBox="0 0 {totals.length * 24} 84"
          preserveAspectRatio="none"
          role="img"
          aria-label="Members present each week"
        >
          <line x1="0" x2={totals.length * 24} y1="12" y2="12" class="grid-line" />
          <line x1="0" x2={totals.length * 24} y1="48" y2="48" class="grid-line" />
          {#if avg > 0}
            <line x1="0" x2={totals.length * 24} y1={avgY} y2={avgY} class="avg" />
          {/if}
          {#each totals as t, i (t.w)}
            {@const h = (t.n / chartMax) * 72}
            <g role="presentation" onmouseenter={() => (hover = i)} onmouseleave={() => (hover = null)}>
              <rect x={i * 24} y="0" width="24" height="84" class="hit" />
              {#if t.n > 0}
                {@const r = Math.min(4, h)}
                <path
                  class="bar"
                  class:cur-bar={t.w === thisWeek}
                  class:on={hover === i}
                  d="M{i * 24 + 4},84 v{-(h - r)} q0,{-r} {r},{-r} h{16 - 2 * r} q{r},0 {r},{r} v{h - r} z"
                >
                  <title>{on(t.w)}: {t.n} of {activeMembers.length}</title>
                </path>
              {/if}
            </g>
          {/each}
          {#if trendPath}
            <path d={trendPath} class="trend-line" />
          {/if}
          {#each trendPts as pt (pt.i)}
            <path d="M{pt.x},{pt.y.toFixed(1)} h0.01" class="trend-dot" class:on={hover === pt.i} />
          {/each}
        </svg>
        {#if avg > 0}
          <span class="avg-tag" style="top: {(avgY / 84) * 100}%" aria-hidden="true">Avg {avg}</span>
        {/if}
      </div>
      <div class="axis hint" aria-hidden="true">
        <span>{on(totals[0]!.w)}</span>
        <span class="axis-mid">
          {hover !== null
            ? `Wk ${weekNum(totals[hover]!.w)} (${on(totals[hover]!.w)}): ${recorded(totals[hover]!.w) ? `${totals[hover]!.n} of ${activeMembers.length}${visitorsIn(totals[hover]!.w) ? ` + ${visitorsIn(totals[hover]!.w)} visitors` : ''}` : 'no register taken'}`
            : `This week: ${totals[totals.length - 1]!.n} of ${activeMembers.length}${visitorsIn(thisWeek) ? ` + ${visitorsIn(thisWeek)} visitors` : ''}`}
        </span>
        <span>{on(totals[totals.length - 1]!.w)}</span>
      </div>
    </figure>
  {/if}

  {#if missed.length}
    <details class="missed no-print">
      <summary>Missed the last 3 weeks ({missed.length})</summary>
      <p class="hint">
        Active members not at {meeting.name} in any of the last three weeks. Send them to the visitation team for a call or
        a visit.{missedAll.length > missed.length
          ? ` ${missedAll.length - missed.length} more ${missedAll.length - missed.length === 1 ? 'has' : 'have'} said they are away, and ${missedAll.length - missed.length === 1 ? 'is' : 'are'} left out.`
          : ''}
      </p>
      <ul>
        {#each missed as p (p.id)}
          {@const seen = lastSeen(p.id)}
          <li data-testid="missed">
            <span>
              {p.name}
              <span class="hint">{seen ? `· last came ${on(seen)}` : `· not in the last ${pastWeeks} weeks`}</span>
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

  {#if unrecorded.length && data.ready}
    <p class="gaps no-print" data-testid="unrecorded">
      No register for {meeting.name} in the week{unrecorded.length > 1 ? 's' : ''} of {unrecorded
        .map((w) => on(w))
        .join(', ')}: those weeks count against nobody.
    </p>
  {/if}
{/snippet}

<svelte:window onbeforeprint={() => flushSync(() => (insights = true))} />

<section class="register" aria-labelledby="reg-title">
  <h2 id="reg-title" class="visually-hidden">Register</h2>

  <div class="controls no-print">
    <label>
      <span class="visually-hidden">Meeting</span>
      <select value={meeting.slug} onchange={(e) => (slug = e.currentTarget.value)}>
        <optgroup label="Meetings">
          {#each data.meetings.filter(takesAttendance) as m (m.slug)}<option value={m.slug}>{m.name}</option>{/each}
        </optgroup>
        {#if data.activities.length}
          <optgroup label="Activities">
            {#each data.activities.filter((a) => !data.meetings.some((m) => m.slug === a.slug)) as a (a.slug)}
              <option value={a.slug}>{a.name}</option>
            {/each}
          </optgroup>
        {/if}
      </select>
    </label>
    <label>
      Weeks
      <select bind:value={n}>
        {#each WEEK_CHOICES as c (c)}<option value={c}>{c}</option>{/each}
      </select>
    </label>
    <div class="nav">
      <button class="btn" onclick={() => (offset -= n)} aria-label="Earlier weeks">
        <Icon name="back" size={20} />
      </button>
      <button class="btn" onclick={() => (offset = 0)} disabled={offset === 0}>This week</button>
      <button
        class="btn"
        onclick={() => (offset = Math.min(0, offset + n))}
        disabled={offset === 0}
        aria-label="Later weeks"
      >
        <Icon name="forward" size={20} />
      </button>
    </div>
    <button class="btn" onclick={() => window.print()} aria-label="Print or save as PDF">
      {narrow ? 'Print' : 'Print or save as PDF'}
    </button>
  </div>

  <h3 class="print-only">
    {meeting.name} register, weeks of {fmt(weeks[0])} to {fmt(addDays(weeks[weeks.length - 1], 6))}
  </h3>

  {#if narrow && data.ready}
    <!-- On a phone the names come first: the chart and the notices open with a tap. -->
    <details class="insights" bind:open={insights}>
      <summary>
        <span>
          {missed.length ? `Chart · ${missed.length} missed 3 weeks` : 'Chart'}
        </span>
        {#if avg > 0}<span class="stat-pill">Avg {avg}/{activeMembers.length}</span>{/if}
      </summary>
      {@render notices()}
    </details>
  {:else}
    {@render notices()}
  {/if}

  <div class="toolbar no-print">
    <div class="segs" role="tablist" aria-label="Order">
      <button role="tab" aria-selected={view === 'name'} class:on={view === 'name'} onclick={() => (view = 'name')}>
        By name
      </button>
      <button
        role="tab"
        aria-selected={view === 'family'}
        class:on={view === 'family'}
        onclick={() => (view = 'family')}
      >
        By family
      </button>
    </div>

    <label class="search">
      <span class="visually-hidden">Search name</span>
      <input type="search" placeholder="Search name…" bind:value={q} autocomplete="off" />
    </label>
  </div>

  <div class="legend no-print" aria-hidden="true">
    <span><span class="mark-ok sm">✓</span> Came</span>
    <span class="sep">·</span>
    <span><span class="mark-ab sm"><Icon name="travel" size={13} /></span> Away</span>
    <span class="sep">·</span>
    <span><span class="cur-swatch"></span> This week</span>
  </div>

  {#if !data.ready}
    <Loading label="Opening the Register…" />
  {:else}
    <div class="scroll" tabindex="-1" use:latest={weeks}>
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
              {@const c = activeMembers.filter((p) => present(w, p.id)).length}
              {@const v = visitorsIn(w)}
              <td class:cur={w === thisWeek} class:zero={c === 0 && !v} data-testid="week-total">
                {c === 0 && !v && w !== thisWeek ? '—' : `${c}/${activeMembers.length}`}
                <!-- (Members out of the membership; then the visitors, and everyone who came.) -->
                {#if v}<small data-testid="week-visitors">+{v} {v === 1 ? 'visitor' : 'visitors'} = {c + v}</small>{/if}
              </td>
            {/each}
            <td></td><td></td>
          </tr>
          <tr class="cols">
            <th scope="col" class="nm">Name</th>
            {#each weeks as w (w)}
              <th scope="col" class="wk" class:cur={w === thisWeek} title="Week {weekNum(w)}: {when}{on(w)}">
                <span class="wk-top">
                  {weekNum(w)}{#if w === thisWeek}<span class="now-pill" aria-hidden="true">Now</span>{/if}
                </span>
                <span class="wk-date" aria-hidden="true">{on(w)}</span>
              </th>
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
                  {g.name}
                  <span class="hint">
                    · {g.people.length}
                    {g.people.length === 1 ? 'person' : 'people'} · came {familyRate(g.people)}% of the time
                  </span>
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
      week is shaded. Grey names are visitors. “Came” counts only the weeks when the register was taken. Scroll sideways on
      a small screen.
    </p>
  {/if}
</section>

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  /* (Said beforehand, in the app, not marked by an usher: a lighter mark.) */
  td.said :global(svg) {
    opacity: 0.55;
  }
  .insights {
    margin-bottom: 0.6rem;
  }
  .insights > summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-height: 44px;
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    font-weight: 600;
    cursor: pointer;
  }
  .insights > summary > span:first-child::before {
    content: '▸ ';
  }
  .insights[open] > summary > span:first-child::before {
    content: '▾ ';
  }
  .insights[open] > summary {
    margin-bottom: 0.6rem;
  }
  .known {
    font-weight: 500;
    color: var(--c-muted);
  }
  .chart {
    margin: 0 0 0.75rem;
    padding: 0.75rem 0.9rem;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    box-shadow: var(--shadow-sm);
  }
  .chart figcaption {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.4rem 0.6rem;
    align-items: center;
    margin-bottom: 0.55rem;
  }
  .chart-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
  }
  .stat-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.14rem 0.55rem;
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 600;
    background: var(--c-bg);
    color: var(--c-muted);
    font-variant-numeric: tabular-nums;
  }
  .stat-pill.t-up {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .stat-pill.t-down {
    background: color-mix(in srgb, var(--c-bad) 14%, var(--c-surface));
    color: var(--c-bad);
  }
  .chart-wrap {
    position: relative;
  }
  .chart svg {
    width: 100%;
    height: 7.25rem;
    display: block;
    overflow: visible;
  }
  .grid-line {
    stroke: var(--c-border);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .bar {
    fill: color-mix(in srgb, var(--c-brand) 30%, var(--c-surface));
    transition: fill 0.12s ease;
  }
  .bar.cur-bar {
    fill: color-mix(in srgb, var(--c-brand) 55%, var(--c-surface));
  }
  .bar.on {
    fill: var(--c-brand);
  }
  .trend-line {
    fill: none;
    stroke: var(--c-brand);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .trend-dot {
    fill: none;
    stroke: var(--c-brand);
    stroke-width: 6;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .trend-dot.on {
    stroke: var(--c-brand-dark);
    stroke-width: 9;
  }
  .hit {
    fill: transparent;
  }
  .avg {
    stroke: var(--c-muted);
    stroke-width: 1.25;
    stroke-dasharray: 4 3;
    vector-effect: non-scaling-stroke;
  }
  /* (At the old end of the chart: the newest bar, the one looked at, stays clear.) */
  .avg-tag {
    position: absolute;
    left: 0;
    transform: translateY(-100%);
    padding: 0.05rem 0.35rem;
    border-radius: 4px;
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--c-muted);
    background: color-mix(in srgb, var(--c-surface) 88%, transparent);
    pointer-events: none;
  }
  .axis {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: 0.35rem;
    font-size: 0.8125rem;
  }
  .axis-mid {
    font-weight: 600;
    color: var(--c-text);
  }
  .gaps {
    margin: 0 0 0.6rem;
    padding: 0.45rem 0.7rem;
    border-radius: var(--radius);
    background: var(--c-band, var(--c-accent));
    font-size: var(--text-sm);
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.45rem;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.45rem;
    margin-bottom: 0.45rem;
    font-size: 0.8125rem;
    color: var(--c-muted);
  }
  .legend > span {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .legend .sep {
    opacity: 0.5;
  }
  .cur-swatch {
    display: inline-block;
    width: 0.9rem;
    height: 0.9rem;
    border-radius: 3px;
    background: color-mix(in srgb, var(--c-accent) 75%, var(--c-surface));
    border: 1px solid color-mix(in srgb, var(--c-brand) 35%, var(--c-border));
  }
  .missed li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem;
    padding: 0.25rem 0;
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
  .search {
    flex: 1 1 14rem;
    max-width: 22rem;
  }
  .search input {
    width: 100%;
  }
  @media (max-width: 560px) {
    .search {
      flex-basis: 8rem;
      max-width: none;
    }
    .insights .stat-pill {
      white-space: nowrap;
    }
    .legend {
      justify-content: flex-start;
    }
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
    overflow: auto;
    max-height: 72vh;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    box-shadow: var(--shadow-sm);
  }
  table {
    border-collapse: separate;
    border-spacing: 0;
    font-size: var(--text-sm);
    min-width: 100%;
  }
  thead {
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--c-surface);
  }
  th,
  td {
    padding: 0.42rem 0.45rem;
    text-align: center;
    border-bottom: 1px solid var(--c-border);
    white-space: nowrap;
  }
  thead th,
  thead td {
    background: var(--c-surface);
  }
  .nm {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--c-surface);
    text-align: left;
    font-weight: 600;
    max-width: 13rem;
    border-right: 1px solid var(--c-border);
  }
  /* Phones: the names take a third of the width, so three or four weeks show beside them. */
  @media (max-width: 600px) {
    .nm {
      max-width: 8.2rem;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }
  thead .nm {
    z-index: 3;
  }
  .nm-in {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }
  .nm-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nm.visitor {
    color: var(--c-muted);
    font-weight: 500;
  }
  .v-tag {
    flex: none;
    font-size: 0.7rem;
    font-weight: 600;
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    background: var(--c-bg);
    color: var(--c-muted);
    border: 1px solid var(--c-border);
  }
  tbody tr:nth-child(even) td,
  tbody tr:nth-child(even) .nm {
    background: color-mix(in srgb, var(--c-bg) 50%, var(--c-surface));
  }
  tbody tr:hover td,
  tbody tr:hover .nm {
    background: var(--c-surface-hover);
  }
  tbody tr.fam th {
    background: var(--c-bg);
  }
  .years th {
    text-align: left;
    font-size: 0.75rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--c-muted);
    font-weight: 600;
    padding-top: 0.5rem;
    padding-bottom: 0.3rem;
  }
  /* (Plain text, not the colour of things that answer a tap.) */
  .totals th {
    color: var(--c-text);
  }
  .totals td {
    font-weight: 700;
    color: var(--c-text);
    font-variant-numeric: tabular-nums;
  }
  .totals td small {
    display: block;
    font-weight: 500;
    font-size: 0.75rem;
    color: var(--c-muted);
    white-space: nowrap;
  }
  .totals td.zero {
    color: var(--c-muted);
    font-weight: 500;
    opacity: 0.75;
  }
  .wk {
    vertical-align: bottom;
    padding-top: 0.45rem;
    padding-bottom: 0.45rem;
  }
  .wk-top {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    font-weight: 700;
  }
  .wk-date {
    display: block;
    font-size: 0.72rem;
    font-weight: 500;
    color: var(--c-muted);
    margin-top: 0.08rem;
  }
  .now-pill {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    background: var(--c-brand);
    color: var(--c-brand-ink);
    line-height: 1.3;
  }
  .cur {
    background: color-mix(in srgb, var(--c-accent) 65%, var(--c-surface)) !important;
    border-left: 1px solid color-mix(in srgb, var(--c-brand) 30%, var(--c-border));
    border-right: 1px solid color-mix(in srgb, var(--c-brand) 30%, var(--c-border));
  }
  thead tr.cols th.cur {
    box-shadow: inset 0 3px 0 var(--c-brand);
  }
  tbody tr:hover td.cur {
    background: color-mix(in srgb, var(--c-accent) 90%, var(--c-surface)) !important;
  }
  .mark-ok,
  .mark-ab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.65rem;
    height: 1.65rem;
    border-radius: 999px;
  }
  .mark-ok {
    background: var(--c-ok-bg);
    color: var(--c-ok);
    font-weight: 700;
  }
  .mark-ab {
    background: color-mix(in srgb, var(--c-wait) 20%, var(--c-surface));
    color: var(--c-muted);
  }
  .mark-ok.sm,
  .mark-ab.sm {
    width: 1.25rem;
    height: 1.25rem;
    font-size: 0.75rem;
  }
  .total {
    color: var(--c-muted);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .came-pill {
    display: inline-block;
    min-width: 2.8rem;
    padding: 0.12rem 0.45rem;
    border-radius: 999px;
    font-size: 0.8125rem;
    font-weight: 600;
    background: var(--c-bg);
    color: var(--c-text);
  }
  .came-pill.hi {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .came-pill.zero {
    background: color-mix(in srgb, var(--c-bg) 70%, var(--c-surface));
    color: var(--c-muted);
    font-weight: 500;
    opacity: 0.75;
  }
  .tr-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.65rem;
    height: 1.5rem;
    border-radius: 999px;
    font-weight: 700;
    background: var(--c-bg);
    color: var(--c-muted);
  }
  .tr-pill.t-up {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .tr-pill.t-down {
    background: color-mix(in srgb, var(--c-bad) 14%, var(--c-surface));
    color: var(--c-bad);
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
      max-height: none;
      border: 0;
      box-shadow: none;
    }
    thead,
    .nm {
      position: static;
    }
  }
</style>
