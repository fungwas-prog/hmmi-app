<script lang="ts">
  /**
   * Cell meetings. A member sees their own cell: when it meets and at whose home. Its
   * moderator and assistant keep its members and host homes, and take its attendance. An
   * Elder sets the cells up and sees them all.
   */
  import { onDestroy } from 'svelte';
  import { collection, getDocs } from 'firebase/firestore';
  import { churchDate } from '../../../shared/attendance';
  import {
    DAYS,
    behind,
    lastMeetingDate,
    meetingLine,
    missedInARow,
    nextHost,
    upcoming,
    type Cell,
    type CellMeeting,
  } from '../../../shared/cells';
  import { showDate } from '../../../shared/dates';
  import { onRoll } from '../../../shared/people';
  import { isElder, type Role } from '../../../shared/roles';
  import { backTabs } from '../../lib/backTabs.svelte';
  import { CellsData } from '../../lib/data/cells.svelte';
  import Empty from '../../lib/Empty.svelte';
  import { getDb } from '../../lib/firebase';
  import Loading from '../../lib/Loading.svelte';
  import { syncFor } from '../../lib/sync/index.svelte';
  import NamePick from '../cards/NamePick.svelte';

  let { uid, roles, personId }: { uid: string; roles: Role[]; personId: string } = $props();

  const today = churchDate(Date.now());
  // svelte-ignore state_referenced_locally
  const elder = isElder(roles);
  let data = $state<CellsData | null>(null);
  // The roll and the families, for an Elder placing people (a moderator cannot read the roll).
  let roll = $state<Map<string, { name: string; phone: string | null; familyId: string | null }>>(new Map());
  let families = $state<{ id: string; name: string }[]>([]);
  let gone = false;
  void (async () => {
    const [db, sync] = await Promise.all([getDb(), syncFor(uid)]);
    if (gone) return;
    data = new CellsData(db, sync, personId, elder);
    if (!elder) return;
    const [p, f] = await Promise.all([getDocs(collection(db, 'people')), getDocs(collection(db, 'families'))]).catch(
      () => [null, null] as const,
    );
    if (p)
      roll = new Map(
        p.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d) => [
            d.id,
            {
              name: String(d.get('name') ?? ''),
              phone: null,
              familyId: (d.get('familyId') as string | null) ?? null,
            },
          ]),
      );
    if (f)
      families = f.docs
        .map((d) => ({ id: d.id, name: String(d.get('name') ?? '') }))
        .sort((a, b) => a.name.localeCompare(b.name));
  })();
  onDestroy(() => {
    gone = true;
    data?.close();
  });

  // Where we are: the cells, or one cell's page (its meeting, its people, its host homes, its set-up).
  type View = 'home' | 'meet' | 'people' | 'hosts' | 'edit';
  let view = $state<View>('home');
  let openId = $state('');
  backTabs(
    () => view,
    (v) => (view = v),
  );
  const cell = $derived(data?.cells.find((c) => c.id === openId) ?? null);
  const met = (c: Cell) => data?.meetings[c.id] ?? [];
  $effect(() => {
    // Those who keep a cell follow its meetings.
    for (const c of data?.cells ?? []) data!.watch(c);
  });
  function go(c: Cell, v: View) {
    openId = c.id;
    view = v;
    said = '';
    scrollTo(0, 0);
  }
  let said = $state('');
  const meets = (c: Cell) => `Meets on ${DAYS[c.day]}s${c.time ? ` at ${c.time}` : ''}`;
  const lead = (c: Cell) => c.leaders.map((l) => `${l.name} (${l.role.toLowerCase()})`).join(', ');

  // ---- A new cell, and a cell's set-up (Elders).
  let form = $state<Cell | null>(null);
  function startNew() {
    form = {
      id: '',
      name: '',
      area: '',
      day: 3,
      time: '18:00',
      leaders: [],
      members: [],
      hosts: [],
      next: null,
      active: true,
    };
    openId = '';
    view = 'edit';
  }
  function edit(c: Cell) {
    form = JSON.parse(JSON.stringify(c)) as Cell;
    go(c, 'edit');
  }
  function setLeader(role: 'Moderator' | 'Assistant', name: string, pid: string | null) {
    if (!form) return;
    const rest = form.leaders.filter((l) => l.role !== role);
    form.leaders = name.trim() && pid ? [...rest, { id: pid, name, role }] : rest;
    said = name.trim() && !pid ? `${name} is not on the church roll: choose a name from the list.` : '';
  }
  async function saveForm() {
    if (!form || !data) return;
    if (!form.name.trim()) return void (said = 'Give the cell a name.');
    const c = { ...form, id: form.id || data.newId() };
    // Whoever leads a cell is in it.
    for (const l of c.leaders)
      if (!c.members.some((m) => m.id === l.id)) c.members = [...c.members, { id: l.id, name: l.name }];
    await data.saveCell(c);
    form = null;
    openId = c.id;
    view = 'home';
    said = `${c.name} is saved.`;
  }
  let sure = $state(false);
  async function remove() {
    if (!cell || !data) return;
    if (!sure) return void (sure = true);
    await data.removeCell(cell);
    sure = false;
    form = null;
    openId = '';
    view = 'home';
  }

  // ---- Its people.
  const inAnother = (id: string) => data?.cells.find((c) => c.id !== openId && c.members.some((m) => m.id === id));
  async function addPeople(list: { id: string; name: string }[]) {
    if (!cell || !data) return;
    const fresh = list.filter((p) => p.name.trim() && !cell.members.some((m) => m.id === p.id));
    if (!fresh.length) return;
    // A person belongs to one cell: added here, they leave the other.
    for (const p of fresh) {
      const other = inAnother(p.id);
      if (other) await data.saveCell({ ...other, members: other.members.filter((m) => m.id !== p.id) });
    }
    await data.saveCell({
      ...cell,
      members: [...cell.members, ...fresh].sort((a, b) => a.name.localeCompare(b.name)),
    });
  }
  let typed = $state('');
  function addTyped() {
    const name = typed.trim().slice(0, 120);
    if (!name) return;
    void addPeople([{ id: `x-${data!.newId().slice(0, 10)}`, name }]);
    typed = '';
  }
  let famId = $state('');
  function addFamily() {
    const list = [...roll.entries()].filter(([, p]) => p.familyId === famId).map(([id, p]) => ({ id, name: p.name }));
    void addPeople(list);
    said = list.length ? `${list.length} added from that family.` : 'That family has nobody on the roll.';
    famId = '';
  }
  function dropPerson(id: string) {
    if (!cell || !data) return;
    if (cell.leaders.some((l) => l.id === id))
      return void (said = 'Whoever leads the cell stays in it. An Elder changes its leaders.');
    void data.saveCell({ ...cell, members: cell.members.filter((m) => m.id !== id) });
  }

  // ---- The homes that host it, in turn.
  let home = $state('');
  function addHost() {
    const h = home.trim().slice(0, 120);
    if (!h || !cell || !data) return;
    if (!cell.hosts.some((x) => x.toLowerCase() === h.toLowerCase()))
      void data.saveCell({ ...cell, hosts: [...cell.hosts, h] });
    home = '';
  }
  function moveHost(i: number, by: number) {
    if (!cell || !data) return;
    const hosts = [...cell.hosts];
    const j = i + by;
    if (j < 0 || j >= hosts.length) return;
    [hosts[i], hosts[j]] = [hosts[j]!, hosts[i]!];
    void data.saveCell({ ...cell, hosts });
  }
  const dropHost = (i: number) =>
    cell && data && void data.saveCell({ ...cell, hosts: cell.hosts.filter((_, k) => k !== i) });
  // Homes to offer: the cell's families (by surname), then its people.
  const homeIdeas = $derived(
    cell
      ? [...new Set(cell.members.map((m) => `The ${m.name.trim().split(/\s+/).at(-1)} home`))].filter(
          (h) => !cell.hosts.includes(h),
        )
      : [],
  );

  // ---- Telling the cell where the next meeting is.
  let nextDate = $state('');
  let nextAt = $state('');
  let nextPlace = $state('');
  // (The cell it is said of: the one opened, or the only one this person keeps.)
  const telling = $derived(
    cell ??
      (data && data.cells.filter((c) => data!.keeps(c)).length === 1 ? data.cells.find((c) => data!.keeps(c))! : null),
  );
  $effect(() => {
    if (!telling || view !== 'home') return;
    const u = upcoming(telling, met(telling), today);
    nextDate = u.date;
    nextAt = u.host;
    nextPlace = u.place;
  });
  async function tell() {
    if (!telling || !data || !nextDate) return;
    await data.saveCell({
      ...telling,
      next: { date: nextDate, host: nextAt.trim().slice(0, 120), place: nextPlace.trim().slice(0, 200) },
    });
    said = 'Saved. The cell sees it on this page.';
  }

  // ---- A meeting: who came, visitors, prayer requests.
  let mDate = $state(today);
  const blank = (date: string, c: Cell): CellMeeting => ({
    date,
    host: c.next?.date === date ? c.next.host : nextHost(c.hosts, met(c).find((m) => m.date < date)?.host ?? ''),
    place: c.next?.date === date ? c.next.place : '',
    present: [],
    visitors: [],
    prayer: '',
    note: '',
    reported: false,
  });
  const meeting = $derived(cell ? (met(cell).find((m) => m.date === mDate) ?? blank(mDate, cell)) : null);
  function takeAttendance(c: Cell, date = lastMeetingDate(c.day, today)) {
    mDate = date;
    go(c, 'meet');
  }
  function save(change: Partial<CellMeeting>) {
    if (!cell || !data || !meeting) return;
    void data.saveMeeting(cell, { ...meeting, ...change });
  }
  function toggle(id: string) {
    if (!meeting) return;
    save({
      present: meeting.present.includes(id) ? meeting.present.filter((x) => x !== id) : [...meeting.present, id],
    });
  }
  let visitor = $state('');
  function addVisitor() {
    const v = visitor.trim().slice(0, 80);
    if (!v || !meeting) return;
    save({ visitors: [...meeting.visitors, v] });
    visitor = '';
  }
  function report() {
    save({ reported: true });
    said = 'The report is sent. The Elders see it.';
  }
</script>

<section class="cells form" aria-labelledby="cells-title" data-testid="cells" data-ready={!!data?.ready}>
  <h2 id="cells-title" class="visually-hidden">Cells</h2>

  {#if !data || !data.ready}
    <Loading label="Opening the cells…" />
  {:else if view === 'edit' && form}
    <!-- A cell's set-up (Elders). -->
    <button type="button" class="btn small" onclick={() => ((form = null), (view = 'home'))}>
      ← Back to the cells
    </button>
    <form class="form card" onsubmit={(e) => (e.preventDefault(), saveForm())} data-testid="cell-form">
      <h3>{form.id ? `Set up ${form.name}` : 'New cell'}</h3>
      <label class="stack">
        Name <input bind:value={form.name} maxlength="80" placeholder="Kyawama cell" required />
      </label>
      <label class="stack">
        Area it covers <input bind:value={form.area} maxlength="120" placeholder="Kyawama, Zambia Compound" />
      </label>
      <div class="two">
        <label class="stack">
          Day it meets
          <select bind:value={form.day}>
            {#each DAYS as d, i (d)}<option value={i}>{d}</option>{/each}
          </select>
        </label>
        <label class="stack">Time <input type="time" bind:value={form.time} /></label>
      </div>
      <label class="stack" for="cell-mod">Moderator</label>
      <NamePick
        id="cell-mod"
        {roll}
        value={form.leaders.find((l) => l.role === 'Moderator')?.name ?? ''}
        onpick={(n, pid) => setLeader('Moderator', n, pid)}
      />
      <label class="stack" for="cell-asst">Assistant</label>
      <NamePick
        id="cell-asst"
        {roll}
        value={form.leaders.find((l) => l.role === 'Assistant')?.name ?? ''}
        onpick={(n, pid) => setLeader('Assistant', n, pid)}
      />
      <p class="muted">
        The moderator and assistant take the cell’s attendance and keep its members and host homes. They need the app
        (People, then App access); no other role is needed.
      </p>
      <label class="check"><input type="checkbox" bind:checked={form.active} /> In use</label>
      {#if said}<p class="error" role="alert">{said}</p>{/if}
      <div class="actions">
        {#if form.id}
          <button type="button" class="btn danger" onclick={remove}>
            {sure ? 'Tap again to remove it' : 'Remove cell'}
          </button>
        {/if}
        <button class="btn btn-primary">Save cell</button>
      </div>
    </form>
  {:else if cell && view === 'meet' && meeting}
    <!-- One meeting: who came. -->
    <button type="button" class="btn small" onclick={() => (view = 'home')}>← Back to {cell.name}</button>
    <div class="card" data-testid="cell-meeting">
      <h3>{cell.name}: attendance</h3>
      <div class="two">
        <label class="stack">Meeting of <input type="date" bind:value={mDate} max={today} /></label>
        <label class="stack">
          At whose home
          <input
            list="cell-hosts"
            value={meeting.host}
            maxlength="120"
            placeholder="The Banda home"
            onchange={(e) => save({ host: e.currentTarget.value })}
          />
        </label>
      </div>
      <datalist id="cell-hosts">
        {#each cell.hosts as h (h)}<option value={h}></option>{/each}
      </datalist>
      <p class="count" role="status" data-testid="cell-count">
        <b>{meetingLine(meeting, cell.members.length)}</b>{meeting.reported ? ' · report sent' : ''}
      </p>
      <ul class="who">
        {#each cell.members as m (m.id)}
          {@const here = meeting.present.includes(m.id)}
          <li>
            <button type="button" class="btn came" class:on={here} aria-pressed={here} onclick={() => toggle(m.id)}>
              <span class="box" aria-hidden="true">{here ? '✓' : ''}</span>
              <span>{m.name}</span>
            </button>
          </li>
        {:else}
          <li class="muted">Nobody is in this cell yet. Add its people first (back, then Members).</li>
        {/each}
      </ul>
      <h4>Visitors</h4>
      {#each meeting.visitors as v, i (i)}
        <p class="visitor">
          {v}
          <button
            type="button"
            class="btn small btn-quiet"
            aria-label="Remove {v}"
            onclick={() => save({ visitors: meeting.visitors.filter((_, k) => k !== i) })}
          >
            Remove
          </button>
        </p>
      {/each}
      <form class="addrow" onsubmit={(e) => (e.preventDefault(), addVisitor())}>
        <input bind:value={visitor} maxlength="80" placeholder="A visitor’s name" aria-label="A visitor’s name" />
        <button class="btn small" disabled={!visitor.trim()}>Add visitor</button>
      </form>
      <label class="stack">
        Prayer requests (for the Elders; not shown to the cell)
        <textarea
          rows="3"
          maxlength="1500"
          value={meeting.prayer}
          onchange={(e) => save({ prayer: e.currentTarget.value })}></textarea>
      </label>
      <label class="stack">
        Anything else to tell the Elders
        <textarea rows="2" maxlength="800" value={meeting.note} onchange={(e) => save({ note: e.currentTarget.value })}
        ></textarea>
      </label>
      <p class="muted">Each tap is saved as you go, with or without a signal.</p>
      <div class="actions">
        <button type="button" class="btn btn-primary" disabled={meeting.reported} onclick={report}>
          {meeting.reported ? 'Report sent ✓' : 'Send the week’s report'}
        </button>
      </div>
      {#if said}<p role="status">{said}</p>{/if}
    </div>
  {:else if cell && view === 'people'}
    <button type="button" class="btn small" onclick={() => (view = 'home')}>← Back to {cell.name}</button>
    <div class="card" data-testid="cell-people">
      <h3>{cell.name}: members ({cell.members.length})</h3>
      {#if elder}
        <label class="stack" for="cell-add">Add someone from the church roll</label>
        <NamePick
          id="cell-add"
          {roll}
          clearOnPick
          onpick={(n, pid) =>
            pid
              ? void addPeople([{ id: pid, name: n }])
              : (said = `${n} is not on the roll: add them in People first.`)}
        />
        <div class="addrow">
          <select bind:value={famId} aria-label="A family to add">
            <option value="">Add a whole family…</option>
            {#each families as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
          </select>
          <button type="button" class="btn small" disabled={!famId} onclick={addFamily}>Add family</button>
        </div>
        <p class="muted">A person belongs to one cell: added here, they leave any other.</p>
      {:else}
        <form class="addrow" onsubmit={(e) => (e.preventDefault(), addTyped())}>
          <input bind:value={typed} maxlength="120" placeholder="A name" aria-label="A name to add" />
          <button class="btn small" disabled={!typed.trim()}>Add to the cell</button>
        </form>
        <p class="muted">
          Type the name of someone who has joined your cell. An Elder links them to the church roll when they are on it.
        </p>
      {/if}
      {#if said}<p role="status">{said}</p>{/if}
      <ul class="list">
        {#each cell.members as m (m.id)}
          {@const missed = missedInARow(met(cell), m.id)}
          <li>
            <span>
              {m.name}
              {#if cell.leaders.some((l) => l.id === m.id)}<span class="tag">
                  {cell.leaders.find((l) => l.id === m.id)!.role}
                </span>{/if}
              {#if missed >= 3 && met(cell).length >= 3}<span class="tag wait">Missed the last {missed}</span>{/if}
            </span>
            <button
              type="button"
              class="btn small btn-quiet"
              aria-label="Remove {m.name}"
              onclick={() => dropPerson(m.id)}
            >
              Remove
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {:else if cell && view === 'hosts'}
    <button type="button" class="btn small" onclick={() => (view = 'home')}>← Back to {cell.name}</button>
    <div class="card" data-testid="cell-hosts-page">
      <h3>{cell.name}: homes that host it</h3>
      <p class="muted">
        The cell meets at these homes in turn, from the top. After each meeting the app offers the next one; you can
        always choose another.
      </p>
      <ol class="list">
        {#each cell.hosts as h, i (h)}
          <li>
            <span>{h}</span>
            <span class="acts">
              <button
                type="button"
                class="btn small btn-quiet"
                disabled={i === 0}
                aria-label="Move {h} up"
                onclick={() => moveHost(i, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                class="btn small btn-quiet"
                disabled={i === cell.hosts.length - 1}
                aria-label="Move {h} down"
                onclick={() => moveHost(i, 1)}
              >
                ↓
              </button>
              <button type="button" class="btn small btn-quiet" aria-label="Remove {h}" onclick={() => dropHost(i)}>
                Remove
              </button>
            </span>
          </li>
        {:else}
          <li class="muted">No homes yet.</li>
        {/each}
      </ol>
      <form class="addrow" onsubmit={(e) => (e.preventDefault(), addHost())}>
        <input
          bind:value={home}
          list="cell-home-ideas"
          maxlength="120"
          placeholder="The Banda home"
          aria-label="A home to add"
        />
        <button class="btn small" disabled={!home.trim()}>Add home</button>
      </form>
      <datalist id="cell-home-ideas">
        {#each homeIdeas as h (h)}<option value={h}></option>{/each}
      </datalist>
    </div>
  {:else}
    <!-- The cells. -->
    {#if elder}
      <div class="top">
        <button type="button" class="btn btn-primary" onclick={startNew}>+ New cell</button>
      </div>
    {/if}
    {#if said}<p role="status">{said}</p>{/if}
    {#if !data.cells.length}
      <Empty icon="cells" title={elder ? 'No cells yet' : 'You are not in a cell yet'}>
        <p>
          {elder
            ? 'Start one: give it a name, its area, its day and a moderator.'
            : 'An Elder places each family in a cell for its area.'}
        </p>
      </Empty>
    {/if}
    {#each data.cells as c (c.id)}
      {@const keeps = data.keeps(c)}
      {@const u = upcoming(c, met(c), today)}
      {@const last = met(c)[0]}
      <article class="card cell" class:off={!c.active} data-testid="cell">
        <header>
          <h3>{c.name}</h3>
          {#if !c.active}<span class="tag">Not in use</span>{/if}
          {#if keeps && data.meetings[c.id] && behind(c, met(c), today)}
            <span class="tag wait" data-testid="cell-behind">No meeting recorded in two weeks</span>
          {/if}
        </header>
        <p class="muted">
          {[c.area, meets(c), `${c.members.length} ${c.members.length === 1 ? 'member' : 'members'}`]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {#if c.leaders.length}<p class="muted">Led by {lead(c)}</p>{/if}
        <p class="next" data-testid="cell-next">
          <b>Next meeting:</b>
          {showDate(u.date, 'dayW')}{c.time ? ` at ${c.time}` : ''}{u.host
            ? `, at ${u.host.replace(/^The /, 'the ')}`
            : ''}{u.place ? ` (${u.place})` : ''}
        </p>
        {#if keeps}
          <div class="acts">
            <button type="button" class="btn small btn-primary" onclick={() => takeAttendance(c)}>
              Take attendance
            </button>
            <button type="button" class="btn small" onclick={() => go(c, 'people')}>
              Members ({c.members.length})
            </button>
            <button type="button" class="btn small" onclick={() => go(c, 'hosts')}>
              Host homes ({c.hosts.length})
            </button>
            {#if elder}<button type="button" class="btn small" onclick={() => edit(c)}>Set up</button>{/if}
          </div>
          {#if telling?.id === c.id}
            <div class="tell">
              <h4>Tell the cell where the next meeting is</h4>
              <div class="two">
                <label class="stack">Date <input type="date" bind:value={nextDate} min={today} /></label>
                <label class="stack">
                  At whose home <input bind:value={nextAt} list="tell-hosts-{c.id}" maxlength="120" />
                </label>
              </div>
              <datalist id="tell-hosts-{c.id}">
                {#each c.hosts as h (h)}<option value={h}></option>{/each}
              </datalist>
              <label class="stack">
                How to find it (optional)
                <input bind:value={nextPlace} maxlength="200" placeholder="Plot 12, behind the market" />
              </label>
              <button type="button" class="btn small" onclick={tell}>Save for the cell</button>
            </div>
          {:else}
            <button type="button" class="btn small btn-quiet" onclick={() => (openId = c.id)}>
              Say where the next meeting is…
            </button>
          {/if}
          {#if last}
            <h4>Past meetings</h4>
            <ul class="list">
              {#each met(c).slice(0, 6) as m (m.date)}
                <li>
                  <button type="button" class="link" onclick={() => takeAttendance(c, m.date)}>
                    {showDate(m.date, 'dayW')}{m.host ? ` · ${m.host}` : ''}
                  </button>
                  <span class="muted">{meetingLine(m, c.members.length)}{m.reported ? ' · reported' : ''}</span>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </article>
    {/each}
  {/if}
</section>

<style>
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--c-brand);
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    min-height: var(--tap);
  }
  .cells {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    gap: 0.75rem;
  }
  .card {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 1rem;
  }
  .card h3 {
    margin: 0;
  }
  .card h4 {
    margin: 1rem 0 0.3rem;
    font-size: var(--text);
  }
  .cell header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .cell.off {
    opacity: 0.7;
  }
  .cell .muted {
    margin: 0.2rem 0 0;
  }
  .next {
    margin: 0.6rem 0;
    padding: 0.5rem 0.7rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .top {
    display: flex;
    justify-content: flex-end;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.6rem;
  }
  .stack {
    display: grid;
    gap: 0.25rem;
    margin-top: 0.6rem;
    font-weight: 600;
  }
  .stack input,
  .stack select,
  .stack textarea {
    font-weight: 400;
    width: 100%;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.8rem;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
  }
  .tell {
    margin-top: 0.8rem;
    padding-top: 0.2rem;
    border-top: 1px solid var(--c-border);
  }
  .tell .btn {
    margin-top: 0.6rem;
  }
  .addrow {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.5rem 0;
  }
  .addrow input,
  .addrow select {
    flex: 1 1 12rem;
    min-width: 0;
  }
  .list {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
  }
  ol.list {
    counter-reset: home;
  }
  ol.list li > span:first-child::before {
    counter-increment: home;
    content: counter(home) '. ';
    color: var(--c-muted);
  }
  .list li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0.4rem 0.75rem;
    padding: 0.35rem 0;
    border-top: 1px solid var(--c-border);
  }
  .who {
    list-style: none;
    margin: 0.5rem 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
    gap: 0.4rem;
  }
  .came {
    width: 100%;
    justify-content: flex-start;
    text-align: left;
    font-weight: 500;
  }
  .came.on {
    background: var(--c-ok-bg);
    border-color: var(--c-ok);
  }
  .box {
    flex: none;
    width: 1.5rem;
    height: 1.5rem;
    display: grid;
    place-items: center;
    border: 2px solid var(--c-muted);
    border-radius: 5px;
    background: var(--c-surface);
    color: var(--c-ok);
    font-weight: 700;
  }
  .came.on .box {
    border-color: var(--c-ok);
  }
  .count {
    margin: 0.8rem 0 0;
  }
  .visitor {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin: 0.2rem 0;
  }
  .danger {
    color: var(--c-bad);
    margin-right: auto;
  }
</style>
