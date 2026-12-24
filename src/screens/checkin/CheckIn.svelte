<script lang="ts">
  import { here as thisDevice } from '../../lib/device';
  import Loading from '../../lib/Loading.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { onDestroy } from 'svelte';
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { CheckInData, Person } from '../../lib/data/checkin.svelte';
  import {
    AWAY_ICONS,
    churchTime,
    flagFor,
    heldOn,
    serviceId,
    serviceNear,
    type Flag,
    type Meeting,
  } from '../../../shared/attendance';
  import { checkIn, undoCheckIn, type Service } from './actions';
  import AwayDialog from './AwayDialog.svelte';
  import AddPersonDialog from './AddPersonDialog.svelte';
  import AskPhone from './AskPhone.svelte';
  import Avatar from '../../lib/Avatar.svelte';
  import { swipe } from '../../lib/swipe';
  import PhonesDialog from './PhonesDialog.svelte';
  import { needsPhone } from '../../../shared/messages';
  import { collection, getDocs } from 'firebase/firestore';
  import { awayOn, type Away } from '../../../shared/away';
  import { loadAway } from '../../lib/data/away';
  import { getDb } from '../../lib/firebase';
  import FamilyCheckIn from './FamilyCheckIn.svelte';
  import { matchesName } from '../../../shared/people';
  import Modal from '../../lib/Modal.svelte';
  import {
    activitiesFor,
    activityId,
    activityLabel,
    activitySlug,
    asMeeting,
    type Activity,
  } from '../../../shared/activities';

  let {
    data,
    sync,
    today,
    onregister,
  }: { data: CheckInData; sync: SyncEngine; today: string; onregister?: () => void } = $props();

  const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAY_LONG = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const FLAG_LABEL: Record<Flag, string> = {
    green: 'Present last week',
    orange: 'Missed recently',
    red: 'Needs a visit',
    visitor: 'Visitor',
  };

  // Today's meetings first, then department meetings (any day), as in Version 55.
  const todays = $derived(data.meetings.filter((m) => m.days.length > 0 && heldOn(m, today)));
  const anyDay = $derived(data.meetings.filter((m) => m.days.length === 0));
  const others = $derived(data.meetings.filter((m) => m.days.length > 0 && !heldOn(m, today)));

  // Activities (an usher's own, or a Planner event) held today, or last night past midnight.
  const acts = $derived(activitiesFor(data.activities, today));
  let picked = $state<string | null>(null);
  // A day with no service: what comes next.
  const next = $derived(serviceNear(data.meetings, today, 1));
  const activity = $derived<Activity | null>(
    picked?.startsWith('act:') ? (acts.find((a) => a.id === picked!.slice(4)) ?? null) : null,
  );
  const meeting = $derived.by<Meeting>(() => {
    if (activity) return asMeeting(activity);
    const chosen = data.meetings.find((m) => m.slug === picked);
    if (chosen) return chosen;
    return todays.find((m) => /sabbath/i.test(m.name)) ?? todays[0] ?? next?.meeting ?? data.meetings[0];
  });
  // With no regular meeting today, today's activity comes first.
  $effect(() => {
    if (picked === null && !todays.length && acts.length) picked = `act:${acts[0]!.id}`;
  });
  const noPhone = $derived(data.people.filter(needsPhone).length);
  let phones = $state(false);
  const longDay = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
  // Nothing regular today and nothing chosen: the page says so, rather than opening the roll for a guess.
  const quiet = $derived(!picked && !todays.length);
  const open = $derived(activity ? true : !quiet && heldOn(meeting, today));
  // An activity's attendance is kept on its own date (an overnight's, on the night it began).
  const svcDate = $derived(activity?.date ?? today);
  const svc = $derived<Service>({ id: serviceId(svcDate, meeting.slug), date: svcDate, meeting });

  // An usher adds an activity not in the list (a brick piling, a clean-up…).
  type NewActivity = { name: string; startTime: string; endTime: string };
  let newAct = $state<NewActivity | null>(null);
  // On a day with nothing scheduled, the page itself asks for the programme's name.
  let programme = $state('');
  let actError = $state('');
  async function addActivity(e: SubmitEvent, a: NewActivity) {
    e.preventDefault();
    const name = a.name.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!name) return void (actError = 'Give the programme a name');
    const slug = activitySlug(name);
    const known = data.meetings.find((m) => m.slug === slug);
    if (known) {
      // A meeting that may be held any day: open it. One with its own day is not held today.
      if (known.days.length && !heldOn(known, today)) return void (actError = `${known.name} is not held today`);
      picked = known.slug;
    } else {
      const id = activityId(today, slug);
      await sync.submit({
        path: `activities/${id}`,
        data: { name, slug, date: today, startTime: a.startTime || null, endTime: a.endTime || null, planId: null },
        byFields: ['by'],
        stamp: ['at'],
        label: `Activity: ${name}`,
      });
      picked = `act:${id}`;
    }
    newAct = null;
    programme = '';
    actError = '';
  }
  function choose(v: string) {
    if (v === 'new') {
      actError = '';
      newAct = { name: '', startTime: '', endTime: '' };
      return;
    }
    picked = v;
  }

  $effect(() => {
    data.watchService(svc.id);
  });

  let q = $state('');
  const shown = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    return needle ? data.people.filter((p) => matchesName(p, needle)) : data.people;
  });
  const toCheck = $derived(shown.filter((p) => !['present', 'away'].includes(data.marks.get(p.id)?.state ?? '')));
  const away = $derived(shown.filter((p) => data.marks.get(p.id)?.state === 'away'));
  const here = $derived(shown.filter((p) => data.marks.get(p.id)?.state === 'present'));
  const hereCount = $derived([...data.marks.values()].filter((m) => m.state === 'present').length);
  const memberCount = $derived(data.people.filter((p) => p.kind === 'member').length);

  function flag(p: Person): Flag {
    return flagFor(p.kind === 'visitor', data.lastSeen.get(p.id) ?? null, today);
  }

  function subtitle(p: Person): string {
    const mark = data.marks.get(p.id);
    if (mark?.state === 'away' && mark.reason) {
      return `${mark.reason} today${mark.note ? ` — ${mark.note}` : ''}`;
    }
    const seen = data.lastSeen.get(p.id);
    const gone = awayOn(awayAll[p.id], today);
    if (gone) return `Said they are away until ${fmtDate(gone.to)}`;
    if (activity?.jobs?.[p.id]) return `Job: ${activity.jobs?.[p.id]}`;
    if (born[p.id] === today.slice(5)) return `Birthday today${seen ? ` · last here ${fmtDate(seen)}` : ''}`;
    const when = seen ? `Last here ${fmtDate(seen)}` : 'Absent 5+ weeks';
    return p.kind === 'visitor' ? `Visitor${seen ? ` · last here ${fmtDate(seen)}` : ''}` : when;
  }

  function fmtDate(d: string) {
    return new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  // Toast with a 10-second Undo after each check-in.
  let toast = $state<{ text: string; undo?: () => void; family?: Person } | null>(null);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string, undo?: () => void, family?: Person) {
    clearTimeout(toastTimer);
    toast = { text, undo, family };
    toastTimer = setTimeout(() => (toast = null), undo ? 10_000 : 4_000);
  }
  onDestroy(() => clearTimeout(toastTimer));

  // What the rest of the app knows about whoever is at the door: a birthday today, a long
  // time away, or that they had said they would be travelling. Said with the check-in.
  let awayAll = $state<Record<string, Away[]>>({});
  let born = $state<Record<string, string>>({});
  void loadAway().then((a) => (awayAll = a));
  void getDb()
    .then((db) => getDocs(collection(db, 'birthdays')))
    .then((snap) => (born = Object.fromEntries(snap.docs.map((d) => [d.id, String(d.get('md') ?? '')]))))
    .catch(() => {});
  function greeting(p: Person): string {
    const out: string[] = [];
    // At a Planner event: what they are down for (kept by whoever keeps the event).
    if (activity?.jobs?.[p.id]) out.push(`has a job: ${activity.jobs?.[p.id]}`);
    if (born[p.id] === today.slice(5)) out.push('Birthday today');
    // (The roll remembers the last five weeks: nobody seen in them has been away a while.)
    if (p.kind === 'member' && data.ready && !data.lastSeen.get(p.id))
      out.push('not seen for 5+ weeks: welcome them back');
    return out.join(' · ');
  }

  async function tapCheckIn(p: Person) {
    const hello = greeting(p);
    await checkIn(sync, svc, p.id, p.name);
    const offline = !navigator.onLine;
    say(
      offline
        ? `${p.name} saved on ${thisDevice} — sent when the signal returns`
        : `✓ ${p.name} checked in${hello ? ` — ${hello}` : ''}`,
      () => undo(p),
      p,
    );
  }
  // Someone just checked in with no number: the message offers to add it.
  let phoneFor = $state<Person | null>(null);

  /** Family members of p not yet checked in to this service. */
  function familyToCheck(p: Person): Person[] {
    if (!p.familyId) return [];
    return data.people.filter(
      (o) => o.id !== p.id && o.familyId === p.familyId && data.marks.get(o.id)?.state !== 'present',
    );
  }
  let familyFor = $state<Person | null>(null);

  // Undo from the row needs a second tap within 4 seconds, as in Version 55.
  let armed = $state<string | null>(null);
  let armTimer: ReturnType<typeof setTimeout> | undefined;
  async function tapHere(p: Person) {
    if (armed !== p.id) {
      armed = p.id;
      clearTimeout(armTimer);
      armTimer = setTimeout(() => (armed = null), 4_000);
      return;
    }
    armed = null;
    await undo(p);
  }
  async function undo(p: Person) {
    toast = null;
    await undoCheckIn(sync, svc, p.id, p.name);
    say(navigator.onLine ? 'Check-in removed' : `Check-in removed — saved on ${thisDevice}`);
  }

  let awayFor = $state<Person | null>(null);
  let adding = $state(false);
</script>

<section class="checkin" aria-labelledby="ci-title">
  <h2 id="ci-title" class="visually-hidden">Check-In</h2>

  <div class="bar">
    <label class="meeting">
      <span class="visually-hidden">Meeting</span>
      <select
        value={activity ? `act:${activity.id}` : quiet ? '' : meeting.slug}
        onchange={(e) => {
          choose(e.currentTarget.value);
          e.currentTarget.value = activity ? `act:${activity.id}` : quiet ? '' : meeting.slug;
        }}
      >
        {#if quiet}<option value="" disabled>Choose a meeting…</option>{/if}
        {#if acts.length}
          <optgroup label="Activities today">
            {#each acts as a (a.id)}<option value="act:{a.id}">{activityLabel(a)}</option>{/each}
          </optgroup>
        {/if}
        {#if todays.length}
          <optgroup label="Today">
            {#each todays as m (m.slug)}<option value={m.slug}>{m.name}</option>{/each}
          </optgroup>
        {/if}
        {#if anyDay.length}
          <optgroup label="Department meetings (any day)">
            {#each anyDay as m (m.slug)}<option value={m.slug}>{m.name}</option>{/each}
          </optgroup>
        {/if}
        {#if others.length}
          <optgroup label="Other days">
            {#each others as m (m.slug)}
              <option value={m.slug}>
                {m.name} · {(m.label ? `${m.label} ` : '') + m.days.map((d) => DAY_SHORT[d]).join('/')}
              </option>
            {/each}
          </optgroup>
        {/if}
        <option value="new">+ Add an activity…</option>
      </select>
    </label>
    <div class="chips" aria-live="polite">
      {#if open}<span class="chip"><strong data-testid="here-count">{hereCount}</strong> here today</span>{/if}
      <span class="chip"><strong>{memberCount}</strong> members</span>
      <!-- (An office job, not the door's: a quiet chip beside the counts, not a row of its own.) -->
      {#if data.ready && noPhone}
        <button class="chip phones" onclick={() => (phones = true)}>
          <Icon name="phone" size={14} />
          {noPhone}
          {noPhone === 1 ? 'number' : 'numbers'} missing
        </button>
      {/if}
    </div>
  </div>

  {#if newAct}
    <Modal title="Add an activity" onclose={() => (newAct = null)}>
      <form class="form" onsubmit={(e) => addActivity(e, newAct!)}>
        <p class="muted">
          For today: something not in the list (a brick piling, a clean-up, a funeral). It is added for every usher.
        </p>
        <label class="stack">
          Activity <input bind:value={newAct.name} maxlength="80" autocomplete="off" placeholder="e.g. Brick piling" />
        </label>
        <div class="grid">
          <label>Starts <input type="time" bind:value={newAct.startTime} /></label>
          <label>Ends <input type="time" bind:value={newAct.endTime} /></label>
        </div>
        {#if actError}<p class="error" role="alert">{actError}</p>{/if}
        <div class="actions">
          <button type="button" class="btn" onclick={() => (newAct = null)}>Cancel</button>
          <button class="btn btn-primary">Add and take attendance</button>
        </div>
      </form>
    </Modal>
  {/if}

  {#if data.fromCache && data.ready}
    <p class="offline" role="status">
      Working offline. Anything you do here is kept on {thisDevice} and sent when the signal returns.
    </p>
  {/if}

  {#if !open}
    <div class="closed">
      <h3>{quiet ? 'No service today' : `No ${meeting.name} today`}</h3>
      {#if quiet}
        <form class="ask" onsubmit={(e) => addActivity(e, { name: programme, startTime: '', endTime: '' })}>
          <label>
            No programme is scheduled for today. If there is one, what is it called?
            <input bind:value={programme} maxlength="80" autocomplete="off" placeholder="e.g. Brick piling" />
          </label>
          <button class="btn btn-primary">Take attendance</button>
          {#if actError}<p class="error" role="alert">{actError}</p>{/if}
        </form>
      {/if}
      {#if !quiet}<p>
          {meeting.name} is held on {meeting.days.map((d) => DAY_LONG[d]).join(' and ')}, so nobody can be checked in to
          it today.
        </p>{/if}
      {#if !todays.length && (next || data.lastService)}
        <dl class="near">
          {#if next}
            <div data-testid="next-service">
              <dt>Next service</dt>
              <dd><b>{next.meeting.name}</b><br />{longDay(next.date)}</dd>
            </div>
          {/if}
          {#if data.lastService}
            <div data-testid="last-service">
              <dt>Last service</dt>
              <dd>
                <b>{data.lastService.name}</b><br />{longDay(data.lastService.date)} · {data.lastService.came} came
              </dd>
              {#if onregister}<button class="btn small" onclick={onregister}>See the Register</button>{/if}
            </div>
          {/if}
        </dl>
      {/if}
      {#if todays.length || anyDay.length}
        <p>{todays.length ? "Today's meetings:" : 'Or is one of these meeting today? Tap it to check people in.'}</p>
        <div class="pick">
          {#each [...todays, ...anyDay] as m (m.slug)}
            <button class="btn" onclick={() => (picked = m.slug)}>{m.name}</button>
          {/each}
        </div>
      {/if}
      {#if !quiet}<p class="else">
          <button class="btn" onclick={() => choose('new')}>+ Something else today…</button>
        </p>{/if}
    </div>
  {:else if !data.ready}
    <Loading label="Opening the roll…" />
  {:else}
    <div class="tools">
      <label class="search">
        <span class="visually-hidden">Search by name</span>
        <input type="search" placeholder="Search name…" bind:value={q} autocomplete="off" enterkeyhint="search" />
      </label>
      <button class="btn" onclick={() => (adding = true)}>+ Member / Visitor</button>
    </div>

    {#snippet row(p: Person)}
      {@const mark = data.marks.get(p.id)}
      {@const f = flag(p)}
      <li
        class="row"
        class:is-here={mark?.state === 'present'}
        class:is-away={mark?.state === 'away'}
        data-testid="row"
        use:swipe={{ enabled: mark?.state !== 'present', on: () => void tapCheckIn(p) }}
      >
        <span class="av">
          <Avatar name={p.name} size={38} />
          <span class="flag {f}" role="img" aria-label={FLAG_LABEL[f]} title={FLAG_LABEL[f]}></span>
        </span>
        <div class="who">
          <span class="name">
            {p.name}{#if p.knownAs && p.knownAs !== p.name}<span class="known"> · {p.knownAs}</span>{/if}
          </span>
          <span class="sub" class:awaynote={mark?.state === 'away'}>
            {#if mark?.state === 'away' && mark.reason}<Icon name={AWAY_ICONS[mark.reason]} size={14} />
            {/if}{subtitle(p)}
          </span>
        </div>
        {#if mark?.state !== 'present'}
          <button class="btn small" onclick={() => (awayFor = p)}>{mark?.state === 'away' ? 'Change' : 'Away'}</button>
          <button class="btn btn-primary" onclick={() => tapCheckIn(p)} aria-label="Check in {p.name}">Check in</button>
        {:else}
          <button
            class="btn here"
            class:armed={armed === p.id}
            onclick={() => tapHere(p)}
            aria-label={armed === p.id ? `Tap again to undo ${p.name}'s check-in` : `${p.name} checked in. Tap to undo`}
          >
            {#if armed === p.id}Undo?{:else}{#if mark.pending}<span data-testid="pending" title="Waiting to send">
                  <Icon name="waiting" size={16} />
                </span>{:else}✓{/if}
              {mark.tapAt ? churchTime(mark.tapAt) : 'Here'}{/if}
          </button>
        {/if}
      </li>
    {/snippet}

    <h3 class="section">To check in ({toCheck.length})</h3>
    {#if toCheck.length}
      <ul class="list">
        {#each toCheck as p (p.id)}{@render row(p)}{/each}
      </ul>
    {:else if !q}
      <p class="muted">Everyone in this list is checked in <Icon name="celebrate" size={18} /></p>
    {:else}
      <p class="muted">Nobody called “{q}” is waiting to be checked in.</p>
    {/if}

    {#if away.length}
      <h3 class="section">Away today ({away.length})</h3>
      <ul class="list">
        {#each away as p (p.id)}{@render row(p)}{/each}
      </ul>
    {/if}

    {#if here.length}
      <h3 class="section">Checked in ({here.length})</h3>
      <ul class="list">
        {#each here as p (p.id)}{@render row(p)}{/each}
      </ul>
    {/if}

    <details class="legend">
      <summary>What the colours mean</summary>
      <ul>
        <li><span class="flag green"></span> Present last week</li>
        <li><span class="flag orange"></span> Missed recently (last here 2–5 weeks ago)</li>
        <li><span class="flag red"></span> Needs a visit (not here for over 5 weeks)</li>
        <li><span class="flag visitor"></span> Visitor</li>
      </ul>
    </details>
  {/if}
</section>

{#if toast}
  <div class="toast" role="status">
    <span>{toast.text}</span>
    <!-- (Undo first: it is the one an usher may need at once.) -->
    {#if toast.undo}<button class="btn small" onclick={toast.undo}>Undo</button>{/if}
    {#if toast.family && familyToCheck(toast.family).length}
      {@const f = toast.family}
      <button
        class="btn small"
        onclick={() => {
          familyFor = f;
          toast = null;
        }}
      >
        Family ({familyToCheck(f).length})
      </button>
    {/if}
    {#if toast.family && needsPhone(toast.family)}
      {@const f = toast.family}
      <button
        class="btn small"
        onclick={() => {
          phoneFor = f;
          toast = null;
        }}
        aria-label="Add a phone number for {f.name}"
      >
        <Icon name="phone" size={16} /> Add number
      </button>
    {/if}
  </div>
{/if}

{#if awayFor}
  <AwayDialog
    {sync}
    {svc}
    person={awayFor}
    mark={data.marks.get(awayFor.id) ?? null}
    onclose={(msg) => {
      awayFor = null;
      if (msg) say(msg);
    }}
  />
{/if}

{#if phones}<PhonesDialog {data} {sync} onclose={() => (phones = false)} />{/if}

{#if phoneFor}
  <AskPhone
    {sync}
    person={phoneFor}
    onclose={(msg) => {
      phoneFor = null;
      if (msg) say(msg);
    }}
  />
{/if}

{#if familyFor}
  <FamilyCheckIn
    {sync}
    {svc}
    person={familyFor}
    others={familyToCheck(familyFor)}
    onclose={(msg) => {
      familyFor = null;
      if (msg) say(msg);
    }}
  />
{/if}

{#if adding}
  <AddPersonDialog
    {sync}
    {svc}
    canCheckIn={open}
    people={data.people}
    onexisting={open
      ? (id) => {
          adding = false;
          const p = data.people.find((x) => x.id === id);
          if (p) void tapCheckIn(p);
        }
      : undefined}
    existingLabel="Check in"
    onclose={(msg) => {
      adding = false;
      if (msg) say(msg);
    }}
  />
{/if}

<style>
  .toast .btn {
    flex: none;
    white-space: nowrap;
  }
  .ask {
    display: grid;
    gap: 0.5rem;
    justify-items: start;
    margin: 0.5rem 0 1rem;
  }
  .ask label {
    display: grid;
    gap: 0.35rem;
    width: 100%;
  }
  .ask input {
    width: 100%;
    max-width: 24rem;
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .known {
    font-weight: 500;
    color: var(--c-muted);
  }
  .checkin {
    max-width: var(--measure-wide);
    margin: 0 auto;
  }
  .bar,
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.75rem;
  }
  /* Search and + stay in reach while the usher scrolls the roll. */
  .tools {
    position: sticky;
    top: 0;
    z-index: 10;
    margin: -0.5rem 0 0.75rem;
    padding: 0.5rem 0;
    background: var(--c-bg);
    border-bottom: 1px solid color-mix(in srgb, var(--c-border) 65%, transparent);
    /* One line on a phone, so the bar takes little of the screen. */
    flex-wrap: nowrap;
  }
  .tools .btn {
    flex: none;
    white-space: nowrap;
    padding: 0 0.9rem;
  }
  select,
  input[type='search'] {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .meeting select {
    font-weight: 600;
  }
  .search {
    flex: 1 1 12rem;
    min-width: 0;
  }
  .search input {
    width: 100%;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .chip {
    padding: 0.25rem 0.75rem;
    border-radius: 999px;
    background: var(--c-accent);
    font-size: var(--text-sm);
  }
  .offline {
    margin: 0 0 0.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-band);
    font-size: var(--text-sm);
  }
  .closed {
    padding: 1rem;
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .error {
    color: var(--c-bad);
  }
  .phones {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-height: 0;
    border: 1px solid var(--c-border);
    background: var(--c-surface);
    color: var(--c-muted);
    cursor: pointer;
  }
  .near {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.6rem;
    margin: 0.75rem 0;
  }
  .near > div {
    padding: 0.75rem 0.9rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-bg);
  }
  .near dt {
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .near dd {
    margin: 0.15rem 0 0.5rem;
  }
  .closed h3 {
    margin: 0 0 0.5rem;
  }
  .else {
    margin: 0.75rem 0 0;
  }
  .pick {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .section {
    margin: 1.25rem 0 0.5rem;
    font-size: var(--text);
    color: var(--c-muted);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-radius: var(--radius-lg);
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    box-shadow: var(--shadow-sm);
    overflow: hidden;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.55rem 0.75rem;
    min-height: 60px;
    transition: background-color 0.15s ease;
    /* Sideways is ours (swipe to check in); up and down scrolls. */
    touch-action: pan-y;
  }
  /* Tinted rows, readable at the door in bright light. */
  .row.is-here {
    background: color-mix(in srgb, var(--c-ok-bg) 70%, var(--c-surface));
  }
  .row.is-away {
    background: color-mix(in srgb, var(--c-band) 55%, var(--c-surface));
  }
  .row + .row {
    border-top: 1px solid var(--c-border);
  }
  .who {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .sub {
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .sub.awaynote {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--c-brand);
  }
  .flag {
    flex: none;
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }
  /* On a person's circle: a small dot at its corner, as chat apps show who is about. */
  .av {
    position: relative;
    flex: none;
    display: inline-flex;
  }
  .av .flag {
    position: absolute;
    right: -2px;
    bottom: -2px;
    box-shadow: 0 0 0 2px var(--c-surface);
  }
  .flag.green {
    background: var(--c-ok);
  }
  .flag.orange {
    background: var(--c-wait);
  }
  .flag.red {
    background: var(--c-bad);
  }
  .flag.visitor {
    background: #9aa0a6;
  }
  .btn.small {
    padding: 0 0.75rem;
    font-weight: 500;
  }
  .btn.here {
    background: var(--c-ok-bg);
    color: var(--c-ok);
    border-color: transparent;
    min-width: 6.5rem;
  }
  .btn.here.armed {
    background: var(--c-bad);
    color: var(--c-bad-ink);
  }
  .muted {
    color: var(--c-muted);
  }
  .legend {
    margin: 1.5rem 0 5rem;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .legend ul {
    list-style: none;
    padding: 0.5rem 0 0;
    margin: 0;
    display: grid;
    gap: 0.25rem;
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 40;
    display: flex;
    gap: 0.75rem;
    align-items: center;
    max-width: calc(100% - 1.5rem);
    padding: 0.5rem 0.5rem 0.5rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
  }
  /* A computer: in the corner, clear of the two columns of names and their buttons. */
  @media (min-width: 900px) {
    .toast {
      left: auto;
      right: 1.5rem;
      bottom: 1.5rem;
      transform: none;
      max-width: 28rem;
    }
  }
  /* Phones: the full width, the words on one line and the buttons under them, so it stays low. */
  @media (max-width: 600px) {
    .toast {
      left: 0.75rem;
      right: 0.75rem;
      transform: none;
      max-width: none;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0.4rem 0.5rem;
      padding: 0.5rem 0.6rem;
    }
    .toast > :global(:first-child) {
      flex: 1 1 100%;
    }
  }
  .toast .btn {
    background: transparent;
    color: var(--c-bg);
    border-color: currentColor;
  }
  /* Small phones: tighter buttons, so names keep their room. */
  @media (max-width: 420px) {
    .row {
      padding: 0.5rem 0.5rem;
      gap: 0.4rem;
    }
    .row :global(.btn) {
      padding: 0 0.7rem;
    }
    .sub {
      font-size: 0.85rem;
    }
  }
  /* Wide screens: the list in two columns, so more names show at once. */
  /* Two columns when the list has about 720 px (beside the side menu on tablets too). */
  @media (min-width: 820px) {
    .list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: 1.5rem;
      padding: 0 0.25rem;
    }
    .row:nth-child(2) {
      border-top: 0;
    }
  }
</style>
