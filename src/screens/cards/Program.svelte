<script lang="ts">
  /**
   * An event's program: its Program item cards in time order (an overnight program runs on
   * past midnight), laid out as an order of service to print. On the night: a countdown for
   * the item running, a tick for each item done (with the time), and notes.
   */
  import Empty from '../../lib/Empty.svelte';
  import { showDate } from '../../../shared/dates';
  import { onDestroy } from 'svelte';
  import HymnText from '../../lib/HymnText.svelte';
  import { addDays, churchDate } from '../../../shared/attendance';
  import WriteProgramme from './WriteProgramme.svelte';
  import { addMinutes, duration, hoursMinutes, program, type Card } from '../../../shared/cards';
  import type { CardsData } from '../../lib/data/cards.svelte';
  import type { Entry, Nav } from './nav';

  let { data, entries, nav, onback }: { data: CardsData; entries: Entry[]; nav: Nav; onback: () => void } = $props();

  // Events with a programme, and those whose programme this person may write.
  const events = $derived(
    entries.filter((e) => e.tree.cards.some((c) => c.type === 'program') || (e.plan.kind === 'event' && e.access.edit)),
  );
  let pick = $state(sessionStorage.getItem('hmmi:prog-event') ?? '');
  const e = $derived(events.find((x) => x.plan.id === pick) ?? events[0]);
  const p = $derived(e ? program(e.tree) : null);
  const live = $derived(!!e && (e.access.program || e.access.edit));
  // The timer is for the day itself (and the morning after an overnight): a tap days before,
  // while the programme is being written, starts nothing.
  const today = churchDate(Date.now());
  const onDay = $derived(!!e && !!e.plan.date && (e.plan.date === today || addDays(e.plan.date, 1) === today));
  let writing = $state(false);
  let team = $state(true);
  let hide = $state(false);
  let setTimes = $state(false);
  let noteFor = $state('');
  let msg = $state('');

  const longDay = (d: string) => (/^\d{4}-\d\d-\d\d$/.test(d) ? showDate(d, 'longY') : '');

  const card = (id: string) => e!.tree.byId.get(id)!;
  const copy = (x: Card): Card => ({ ...x, d: { ...x.d }, people: x.people.map((q) => ({ ...q })) });
  function upd(id: string, mut: (x: Card) => void) {
    const c = card(id);
    const after = copy(c);
    mut(after);
    void data.save(e!.plan, c, after);
  }
  // Crossing out an item starts the timer on the next one.
  function setDone(id: string, on: boolean) {
    upd(id, (x) => {
      x.done = on;
      // How long it really took, for next time (when its timer was started).
      const from = Number(x.d.startedAt) || 0;
      if (on && from) x.d.took = Math.max(1, Math.round((Date.now() - from) / 60000));
      if (!on) {
        x.doneTime = null;
        delete x.d.took;
      }
    });
    if (on) {
      const ix = p!.items.findIndex((i) => i.id === id);
      const nx = p!.items.slice(ix + 1).find((i) => !i.done);
      if (nx && onDay) upd(nx.id, (x) => (x.d.startedAt = Date.now()));
    }
  }
  function setTime(id: string, start: string, mins: string) {
    const m = Number(mins);
    if (mins !== '' && (!Number.isFinite(m) || m < 0 || m >= 1440))
      return void (msg = 'Minutes must be between 0 and 1439');
    msg = '';
    upd(id, (x) => {
      x.time = start || null;
      if (mins === '') {
        delete x.d.mins;
        delete x.d.end;
      } else {
        x.d.mins = Math.round(m);
        if (start) x.d.end = addMinutes(start, m);
        else delete x.d.end;
      }
    });
  }
  function runOn() {
    const its = p!.items;
    let t = e!.tree.times(card(its[0]!.id)).start;
    if (!t) return void (msg = 'Give the first item a start time first');
    let stopped = '';
    for (const it of its) {
      const c = card(it.id);
      const m = it.mins;
      const from = t!;
      if (!m) {
        upd(it.id, (x) => {
          x.time = from;
          delete x.d.end;
        });
        stopped = c.title;
        break;
      }
      upd(it.id, (x) => {
        x.time = from;
        x.d.mins = m;
        x.d.end = addMinutes(from, m);
      });
      t = addMinutes(from, m);
    }
    msg = stopped ? `${stopped} has no minutes, so the items after it were left as they were.` : '';
  }

  // The countdown, ticking once a second.
  let now = $state(Date.now());
  const timer = setInterval(() => (now = Date.now()), 1000);
  onDestroy(() => clearInterval(timer));
  const clock = (sec: number) => {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${h ? `${h}:${String(m).padStart(2, '0')}` : String(m)}:${String(s).padStart(2, '0')}`;
  };
  const running = $derived(p?.items.find((i) => !i.done) ?? null);
  const doneN = $derived(p?.items.filter((i) => i.done).length ?? 0);
  const left = $derived(running && running.started ? running.mins * 60 - (now - running.started) / 1000 : null);
  // What comes after the item now running, and when the night will end at this rate.
  const after = $derived(running && p ? p.items.slice(p.items.indexOf(running) + 1).filter((i) => !i.done) : []);
  const finish = $derived.by(() => {
    if (!running || !p || !(running.started || doneN)) return null;
    const cur = running.started && running.mins ? Math.max(0, left!) : running.mins * 60;
    const at = new Date(now + (cur + after.reduce((a, i) => a + i.mins, 0) * 60) * 1000);
    const hm = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lusaka' });
    const last = p.items.at(-1)!;
    if (last.start === null || !last.mins) return { hm, late: null };
    const [h, m] = hm.split(':').map(Number);
    let late = (h! * 60 + m! - (last.start + last.mins)) % 1440;
    if (late > 720) late -= 1440;
    if (late <= -720) late += 1440;
    // (Run through on another day, or hours from the planned time: early or late says nothing.)
    return { hm, late: Math.abs(late) > 240 ? null : late };
  });
  const gaps = $derived(p?.items.filter((i) => !i.time || !i.mins || !i.by).length ?? 0);
</script>

<div class="noprint">
  <button type="button" class="btn sm" onclick={onback}>← Back to planner</button>
  <h2 class="lhead">Programme</h2>
</div>

{#if !e || !p}
  <Empty icon="programme" title="No programme yet">
    <p>It is written on an event: start an event in the Planner first.</p>
  </Empty>
{:else}
  <div class="noprint" style="display:flex;justify-content:flex-end">
    <button type="button" class="btn sm" aria-expanded={!hide} onclick={() => (hide = !hide)}>
      {hide ? 'Show settings' : 'Hide settings'}
    </button>
  </div>
  {#if !hide}
    <div class="pbox noprint">
      {#if events.length > 1}
        <div class="fld">
          <label for="pg-event">Event</label>
          <select
            id="pg-event"
            value={e.plan.id}
            onchange={(ev) => {
              pick = ev.currentTarget.value;
              sessionStorage.setItem('hmmi:prog-event', pick);
            }}
          >
            {#each events as x (x.plan.id)}<option value={x.plan.id}>{x.plan.title}</option>{/each}
          </select>
        </div>
      {/if}
      <p class="muted">
        The date, venue and theme come from the event’s own page.
        <button type="button" class="btn sm" onclick={() => nav.details(e.plan.id, null)}>Change them ›</button>
      </p>
      <label class="chk">
        <input type="checkbox" bind:checked={team} />Include the serving team (ushers, security, translators)
      </label>
      {#if e.access.edit}
        <details class="drawer" bind:open={writing} data-testid="write-programme">
          <summary>{p.items.length ? 'Add items by typing them' : 'Write the programme'}</summary>
          <div>
            {#key e.plan.id}<WriteProgramme {data} {e} onadded={() => (writing = false)} />{/key}
          </div>
        </details>
      {/if}
      {#if e.access.edit && p.items.length}
        <details class="drawer" bind:open={setTimes}>
          <summary>Set times</summary>
          <div>
            <p class="muted">
              Give each item a start time: each one ends when the next begins, unless you give its minutes. Or set the
              first start time and every item’s minutes, then run the times on.
            </p>
            {#each p.items as it (it.id)}
              {@const c = card(it.id)}
              <div class="addrow" style="flex-wrap:nowrap">
                <span style="flex:1;min-width:0;font-size:var(--text-sm);overflow-wrap:anywhere">{c.title}</span>
                <input
                  type="time"
                  style="width:8rem;flex:none"
                  aria-label="Start time of {c.title}"
                  value={c.time ?? ''}
                  onchange={(ev) => setTime(it.id, ev.currentTarget.value, String(duration(c) || ''))}
                />
                <input
                  type="number"
                  style="width:5.5rem;flex:none"
                  min="0"
                  step="1"
                  inputmode="numeric"
                  placeholder={it.mins ? String(it.mins) : 'min'}
                  aria-label="Minutes for {c.title}"
                  value={duration(c) || ''}
                  onchange={(ev) => setTime(it.id, c.time ?? '', ev.currentTarget.value)}
                />
              </div>
            {/each}
            <button type="button" class="btn sm" style="margin-top:0.5rem" onclick={runOn}>
              Run the start times on from the first item
            </button>
            {#if msg}<div class="hint" role="status">{msg}</div>{/if}
          </div>
        </details>
      {/if}
      <div class="addrow">
        <button type="button" class="btn btn-primary sm" onclick={() => window.print()}>Print or save as PDF</button>
      </div>
    </div>
    {#if gaps}
      <div class="hint noprint">
        {gaps}
        {gaps === 1 ? 'item is' : 'items are'} missing a time, the minutes or a leader. They print with a blank in that column.
      </div>
    {/if}
    {#if doneN}<div class="hint ok noprint">{doneN} of {p.items.length} items done.</div>{/if}
  {/if}

  {#if p.items.length}
    <div
      class="pcd noprint"
      class:low={left !== null && left >= 0 && left <= 60}
      class:over={left !== null && left < 0}
      data-testid="countdown"
    >
      {#if !running}
        <div class="pcd-main"><strong>Programme finished</strong><small>All {p.items.length} items done</small></div>
      {:else}
        <div class="pcd-main">
          <small>{running.started ? 'Now' : 'Up next'} · {doneN} of {p.items.length} done</small>
          <strong>{running.title}</strong>
          <small>
            {[
              running.by ? `Led by ${running.by}` : '',
              running.time ? `planned ${running.time}` : '',
              running.mins ? `${running.mins} min` : 'no minutes set',
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
          {#if after.length}
            <small data-testid="then">
              Then: {after[0]!.title}{after[0]!.by ? `, ${after[0]!.by}` : ''}{after[0]!.mins
                ? ` (${after[0]!.mins} min)`
                : ''}
            </small>
          {/if}
          {#if finish}
            <small data-testid="finish" class:plate={(finish.late ?? 0) > 2}>
              Expected finish {finish.hm}{finish.late === null
                ? ''
                : finish.late > 2
                  ? ` · ${hoursMinutes(finish.late)} late`
                  : finish.late < -2
                    ? ` · ${hoursMinutes(-finish.late)} early`
                    : ' · on time'}
            </small>
          {/if}
        </div>
        <div class="pcd-right">
          <div class="pcd-time" role="timer">
            {#if running.started}{running.mins
                ? clock(Math.abs(left!))
                : clock((now - running.started) / 1000)}{:else}{running.mins ? clock(running.mins * 60) : '–'}{/if}
          </div>
          <small>
            {running.started ? (running.mins ? (left! >= 0 ? 'left' : 'over time') : 'running') : 'allocated'}
          </small>
        </div>
        {#if live && !onDay}
          <small class="muted">The timer can be started on the day.</small>
        {:else if live}
          <div class="pcd-acts">
            {#if !running.started}
              <button type="button" class="btn sm" onclick={() => upd(running.id, (x) => (x.d.startedAt = Date.now()))}>
                Start
              </button>
            {:else}
              <button type="button" class="btn sm" onclick={() => setDone(running.id, true)}>
                {p.items.slice(p.items.indexOf(running) + 1).some((i) => !i.done) ? 'Finished, start next' : 'Finished'}
              </button>
              <button type="button" class="btn sm" onclick={() => upd(running.id, (x) => (x.d.startedAt = Date.now()))}>
                Restart timer
              </button>
            {/if}
          </div>
        {/if}
      {/if}
    </div>
  {/if}

  <div class="sheet" data-testid="program-sheet">
    <img class="plogo" src="/icons/icon-192.png" alt="" width="72" height="72" />
    <h2 class="ptitle">{e.plan.title}</h2>
    {#if e.plan.description}<p class="ptheme">{e.plan.description}</p>{/if}
    {#if longDay(e.plan.date) || e.plan.location}
      <p class="pmeta">{[longDay(e.plan.date), e.plan.location].filter(Boolean).join('  ·  ')}</p>
    {/if}
    <table class="ptable">
      <thead>
        <tr>
          {#if live}<th class="ptick"><span class="visually-hidden">Done</span></th>{/if}
          <th>Time</th>
          <th class="thmin">Min</th>
          <th>Item</th>
          <th>Led by</th>
        </tr>
      </thead>
      <tbody>
        {#each p.items as it (it.id)}
          <tr class:pdone={it.done} data-testid="program-item">
            {#if live}
              <td class="ptick">
                <button
                  type="button"
                  class="tick"
                  aria-pressed={it.done}
                  aria-label="{it.done ? 'Mark not done' : 'Cross out'}: {it.title}"
                  onclick={() => setDone(it.id, !it.done)}
                >
                  <span>✓</span>
                </button>
              </td>
            {/if}
            <td class="ptime">{it.time}</td>
            <td class="pmin">{it.mins || ''}</td>
            <td class="pitem">
              <strong><HymnText text={it.title} /></strong>
              {#if live && doneN && running?.id === it.id}<span class="pnext">Next</span>{/if}
              {#each it.subs as s (s)}<small>{s}</small>{/each}
              {#if it.done && it.doneAt}
                <small class="pdoneat">
                  Done at {it.doneAt}{it.took ? ` · took ${it.took} min${it.mins ? ` (planned ${it.mins})` : ''}` : ''}
                </small>
              {/if}
              {#if noteFor === it.id}
                <div class="pnotebox">
                  <textarea
                    rows="2"
                    aria-label="Note for {it.title}"
                    placeholder="What happened, changes, things to follow up"
                    value={it.note}
                    maxlength="400"
                    onchange={(ev) => {
                      const v = ev.currentTarget.value.trim();
                      upd(it.id, (x) => {
                        if (v) x.d.runNote = v;
                        else delete x.d.runNote;
                      });
                    }}></textarea>
                  <button type="button" class="btn sm" onclick={() => (noteFor = '')}>Done</button>
                </div>
              {:else}
                {#if it.note}<small class="pnote">Note: {it.note}</small>{/if}
                {#if live}
                  <button type="button" class="pnotebtn noprint" onclick={() => (noteFor = it.id)}>
                    {it.note ? 'Edit note' : 'Add note'}
                  </button>
                {/if}
              {/if}
            </td>
            <td class="pby">{it.by}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if p.total}<p class="ptotal">Total time allocated: {p.total} minutes ({hoursMinutes(p.total)})</p>{/if}
    {#if team && p.teams.length}
      <h3 class="pteam">Serving team</h3>
      {#each p.teams as t (t.title)}
        <p class="pgroup"><strong>{t.title}</strong>{t.lead ? `  (in charge: ${t.lead})` : ''}</p>
        <!-- (One line of names, not a column: the team fits beside the programme on one page.) -->
        {#if t.members.length}
          <p class="pmembers">{t.members.map((m) => `${m.name}${m.extra ? ` (${m.extra})` : ''}`).join(', ')}</p>
        {/if}
      {/each}
    {/if}
  </div>
{/if}

<style>
  .pcd {
    position: sticky;
    top: 8px;
    z-index: 5;
    display: flex;
    gap: 0.6rem 1rem;
    align-items: center;
    flex-wrap: wrap;
    background: #1f2a6b;
    color: #fff;
    border-radius: 12px;
    padding: 0.7rem 1rem;
  }
  .pcd.low {
    background: #8a4b00;
  }
  .pcd.over {
    background: #9c2219;
  }
  .pcd-main {
    flex: 1;
    min-width: 180px;
  }
  .pcd-main strong {
    display: block;
    font-size: 1.2rem;
  }
  .pcd small {
    display: block;
    font-size: 0.85rem;
    opacity: 0.85;
  }
  .pcd-right {
    text-align: right;
  }
  .pcd small.plate {
    opacity: 1;
    font-weight: 700;
  }
  .pcd-time {
    font-size: 2.3rem;
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .pcd-acts {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    width: 100%;
  }
  .pcd :global(.btn) {
    background: rgb(255 255 255 / 0.14);
    color: #fff;
    border-color: rgb(255 255 255 / 0.45);
  }
  .sheet {
    background: #fff;
    color: #16181f;
    border: 1px solid var(--c-border);
    border-radius: 6px;
    padding: 1.6rem 1.4rem 1.8rem;
    color-scheme: light;
  }
  .plogo {
    display: block;
    margin: 0 auto 0.6rem;
  }
  .ptitle {
    font-size: 1.6rem;
    text-align: center;
    margin: 0;
  }
  .ptheme {
    text-align: center;
    font-style: italic;
    margin: 0.4rem 0 0;
    color: #3b3f4d;
  }
  .pmeta {
    text-align: center;
    margin: 0.3rem 0 0;
    color: #3b3f4d;
  }
  .ptable {
    width: 100%;
    border-collapse: collapse;
    margin-top: 1.2rem;
    border-top: 2px solid #16181f;
  }
  .ptable th {
    font-size: 0.7rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #6a6f80;
    text-align: left;
    font-weight: 600;
    padding: 0.5rem 0.5rem 0.4rem 0;
    border-bottom: 1px solid #c9ccd6;
  }
  .ptable td {
    padding: 0.6rem 0.5rem 0.6rem 0;
    border-bottom: 1px solid #e1e3ea;
    vertical-align: top;
  }
  .ptime {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    width: 1%;
    padding-right: 1rem !important;
  }
  .pmin {
    white-space: nowrap;
    width: 1%;
    text-align: right;
    padding-right: 1rem !important;
    color: #3b3f4d;
  }
  .ptable th.thmin {
    text-align: right;
    padding-right: 1rem;
  }
  .ptick {
    width: 1%;
    padding-right: 0.6rem !important;
  }
  .sheet .tick span {
    background: #fff;
    border-color: #6f7689;
  }
  .sheet .tick[aria-pressed='true'] span {
    background: #17603a;
    border-color: #17603a;
    color: #fff;
  }
  .pdone .pitem strong,
  .pdone .ptime,
  .pdone .pmin,
  .pdone .pby {
    text-decoration: line-through;
    color: #8b90a0;
  }
  .pnext {
    display: inline-block;
    font-size: 0.7rem;
    font-weight: 600;
    padding: 0 0.5rem;
    border-radius: 999px;
    background: #2f3f9e;
    color: #fff;
    margin-left: 0.3rem;
  }
  .pitem small {
    display: block;
    font-size: 0.8rem;
    color: #5a5f70;
  }
  .pitem .pnote {
    font-style: italic;
    color: #2b2e39;
  }
  .pitem .pdoneat {
    color: #17603a;
  }
  .pnotebtn {
    display: block;
    margin-top: 0.25rem;
    padding: 0.1rem 0;
    background: none;
    border: 0;
    color: #2f3f9e;
    font-size: 0.85rem;
    cursor: pointer;
    text-decoration: underline;
  }
  .pnotebox {
    margin-top: 0.4rem;
    display: grid;
    gap: 0.4rem;
    justify-items: start;
  }
  .pnotebox textarea {
    background: #fff;
    color: #16181f;
  }
  .pby {
    text-align: right;
    padding-right: 0 !important;
  }
  .ptotal {
    margin: 0.8rem 0 0;
    font-weight: 600;
  }
  .pteam {
    margin: 1.5rem 0 0.2rem;
  }
  .pgroup {
    margin: 0.7rem 0 0.1rem;
  }
  .pmembers {
    margin: 0;
  }
  @media (max-width: 560px) {
    .sheet {
      padding: 1.2rem 0.9rem;
    }
    .ptable,
    .ptable tbody {
      display: block;
    }
    .ptable thead {
      display: none;
    }
    .ptable tr {
      display: grid;
      grid-template-columns: auto 1fr auto;
      column-gap: 0.7rem;
      row-gap: 0.1rem;
      padding: 0.6rem 0;
      border-bottom: 1px solid #e1e3ea;
    }
    .ptable td {
      border: 0;
      padding: 0 !important;
      width: auto;
    }
    .ptick {
      grid-column: 1;
      grid-row: 1 / span 3;
    }
    .ptime {
      grid-column: 2;
      grid-row: 1;
      font-weight: 600;
    }
    .pmin {
      grid-column: 3;
      grid-row: 1;
    }
    .pmin:not(:empty)::after {
      content: ' min';
    }
    .pitem {
      grid-column: 2 / span 2;
      grid-row: 2;
    }
    .pby {
      grid-column: 2 / span 2;
      grid-row: 3;
      text-align: left;
      color: #3b3f4d;
    }
    .pby:not(:empty)::before {
      content: 'Led by ';
    }
  }
  @media print {
    :global(header),
    :global(nav),
    .noprint {
      display: none !important;
    }
    .sheet {
      border: 0;
      padding: 0;
    }
    /* On paper: no boxes to tick, closer lines so a night's programme sits on one page,
       names kept on one line, and nothing split across two pages. */
    .ptick {
      display: none;
    }
    .plogo {
      width: 44px;
      height: 44px;
      margin-bottom: 0.2rem;
    }
    .ptitle {
      font-size: 1.35rem;
    }
    .ptable {
      margin-top: 0.7rem;
    }
    .ptable td {
      padding: 0.18rem 0.5rem 0.18rem 0;
    }
    .pby {
      white-space: nowrap;
    }
    .ptable tr,
    .pgroup,
    .pmembers {
      break-inside: avoid;
    }
    .pteam {
      margin-top: 0.9rem;
      break-after: avoid;
    }
    .pgroup {
      margin-top: 0.45rem;
      break-after: avoid;
    }
    .ptotal {
      margin-top: 0.5rem;
    }
    .sheet {
      font-size: 0.9rem;
    }
    /* The sheet takes the paper's whole width (the screen's own margins are not the paper's). */
    :global(main),
    :global(.screen),
    :global(.cards) {
      max-width: none !important;
      width: auto !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    :global(html),
    :global(body) {
      background: #fff !important;
    }
    @page {
      margin: 11mm 14mm;
    }
  }
</style>
