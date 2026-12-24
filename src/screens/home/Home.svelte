<script lang="ts">
  import MyPledge from './MyPledge.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { onDestroy } from 'svelte';
  import { collection, deleteDoc, doc, getDoc, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { addDays, churchDate, DEFAULT_MEETINGS, type Meeting } from '../../../shared/attendance';
  import AfterService from './AfterService.svelte';
  import WaitingCard from './WaitingCard.svelte';
  import { notifyOthers } from '../../lib/push';
  import TodayWord from './TodayWord.svelte';
  import TodayCard from './TodayCard.svelte';
  import StudyReader from '../../lib/StudyReader.svelte';
  import type { SermonNote } from '../../../shared/library';
  import { hasStudy, studyOf } from '../../../shared/study';
  import HomeEditor, { type Kind, type Values } from './HomeEditor.svelte';
  import { current, fastingLine, latestNotes, programmes, sabbathLine, upcoming } from '../../../shared/home';
  import { toActivity, type Activity } from '../../../shared/activities';
  import { isCare, isLeader, isUsher, screensFor, type Role, type Tab } from '../../../shared/roles';
  import { greeting as birthdayWish, upcomingBirthdays, type Birthday } from '../../../shared/birthdays';
  import { whatsApp } from '../../../shared/messages';
  import { readingRefs, type Ref } from '../../../shared/bible';

  let {
    uid,
    elder = false,
    personId,
    roles,
    roleLabels,
    fallbackName,
    ongo,
    onbible,
  }: {
    uid: string;
    /** Elders write service notes, announcements and programmes. */
    elder?: boolean;
    personId: string;
    roles: Role[];
    roleLabels: string;
    fallbackName: string;
    ongo: (t: Tab) => void;
    /** Opens the Bible at a passage. */
    onbible: (r: Ref) => void;
  } = $props();

  type Note = SermonNote;
  interface Event {
    id: string;
    title: string;
    date: string;
    endDate: string | null;
    startTime: string | null;
    endTime: string | null;
    location: string | null;
    description: string | null;
  }
  interface Announcement {
    id: string;
    title: string;
    body: string | null;
    department: string | null;
    showFrom: string | null;
    showUntil: string | null;
    eventDate: string | null;
    eventTime: string | null;
    venue: string | null;
    contact: string | null;
  }
  interface Duty {
    id: string;
    dept: string;
    role: string | null;
  }

  const today = churchDate(Date.now());
  let name = $state('');
  let notes = $state<Note[]>([]);
  let events = $state<Event[]>([]);
  // The Planner's events, and what the ushers added in Check-In.
  let activities = $state<Activity[]>([]);
  let announcements = $state<Announcement[]>([]);
  let duties = $state<Duty[]>([]);
  let meetings = $state<Meeting[]>(DEFAULT_MEETINGS);
  let deptNames = $state<string[]>([]);
  let editing = $state<{ kind: Kind; id: string | null; initial: Values } | null>(null);
  // The service notes open as a study to read.
  let reading = $state<Note | null>(null);
  let toast = $state('');
  let birthdays = $state<Birthday[]>([]);
  let phones = $state<Record<string, string | null>>({});
  let myDay = $state('');
  let myMonth = $state('');
  const stops: Unsubscribe[] = [];
  const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  // Those who can read the roll (ushers, the care team, Elders) can send a greeting.
  const canGreet = $derived(isUsher(roles) || isCare(roles));
  const soonBirthdays = $derived(upcomingBirthdays(birthdays, today));
  const mineKnown = $derived(birthdays.some((b) => b.personId === personId));

  async function saveMyBirthday() {
    if (!myDay || !myMonth) return;
    const md = `${myMonth.padStart(2, '0')}-${myDay.padStart(2, '0')}`;
    const sync = await syncFor(uid);
    await sync.submit({
      path: `birthdays/${personId}`,
      data: { name: (name || fallbackName).slice(0, 120), md },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: 'My birthday',
    });
    toast = 'Thank you — the church will celebrate you';
    setTimeout(() => (toast = ''), 3000);
  }

  function edit(kind: Kind, id: string | null = null, item: object = {}) {
    editing = { kind, id, initial: { ...(item as Values) } };
  }
  async function save(path: string, data: Values) {
    const sync = await syncFor(uid);
    await sync.submit({ path, data, byFields: ['updatedBy'], stamp: ['updatedAt'], label: `Home: ${path}` });
    if (path.startsWith('announcements/') && data.status === 'published')
      notifyOthers('announcement', path.split('/')[1]!);
    toast = 'Saved';
    setTimeout(() => (toast = ''), 2500);
  }
  async function remove(path: string) {
    await deleteDoc(doc(await getDb(), path));
    toast = 'Removed';
    setTimeout(() => (toast = ''), 2500);
  }

  const first = $derived((name || fallbackName).split(/[\s@]/)[0] || 'friend');
  // Shortcuts to the screens that are behind More on a phone (the first four have tabs).
  const SHORT: Partial<Record<Tab, string>> = {
    hymns: 'Hymns',
    bible: 'Bible',
    planner: 'Planner',
    care: 'Care',
    library: 'Library',
    expenses: 'Approvals',
    people: 'People',
    register: 'Register',
  };
  const shortcuts = $derived(
    screensFor(roles)
      .slice(4)
      .filter((t) => t in SHORT)
      .sort((a, b) => Object.keys(SHORT).indexOf(a) - Object.keys(SHORT).indexOf(b))
      .slice(0, 4)
      .map((t) => [t, SHORT[t]!] as const),
  );
  const greeting = $derived.by(() => {
    const h = Number(
      new Intl.DateTimeFormat('en-GB', { hour: 'numeric', timeZone: 'Africa/Lusaka' }).format(new Date()),
    );
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  });
  const sabbath = sabbathLine(today);
  const fasting = fastingLine(today);
  const shownNotes = $derived(latestNotes(notes, today));
  const nextEvents = $derived(upcoming(programmes(events, activities), today));
  const nowAnnouncements = $derived(current(announcements, today));

  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const long = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  const short = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  const lines = (t: string | null) =>
    (t ?? '')
      .split(/\n|(?:^|\s)•\s*/)
      .map((x) => x.trim())
      .filter(Boolean);

  async function start() {
    const db = await getDb();
    void getDoc(doc(db, 'people', personId))
      .then((d) => (name = String(d.get('name') ?? '')))
      .catch(() => {});
    // Members see notes that are not for leaders only (the rules insist the query says so).
    const notesQ = isLeader(roles)
      ? collection(db, 'serviceNotes')
      : query(collection(db, 'serviceNotes'), where('leadersOnly', '==', false));
    let depts: Record<string, string> = {};
    let rosterRows: { id: string; deptId: string; role: string | null; active: boolean }[] = [];
    const showDuties = () =>
      (duties = rosterRows
        .filter((r) => r.active)
        .map((r) => ({ id: r.id, dept: depts[r.deptId] ?? r.deptId, role: r.role }))
        .sort((a, b) => a.dept.localeCompare(b.dept)));
    stops.push(
      onSnapshot(
        notesQ,
        (snap) =>
          (notes = snap.docs.map((d) => ({
            id: d.id,
            date: String(d.get('date') ?? ''),
            service: String(d.get('service') ?? ''),
            sermonTitle: s(d.get('sermonTitle')),
            preacher: s(d.get('preacher')),
            readings: s(d.get('readings')),
            bigIdea: s(d.get('bigIdea')),
            takeaways: s(d.get('takeaways')),
            prayerPoints: s(d.get('prayerPoints')),
            notes: s(d.get('notes')),
            leadersOnly: d.get('leadersOnly') === true,
          }))),
        () => {},
      ),
      onSnapshot(
        collection(db, 'events'),
        (snap) =>
          (events = snap.docs.map((d) => ({
            id: d.id,
            title: String(d.get('title') ?? ''),
            date: String(d.get('date') ?? ''),
            endDate: s(d.get('endDate')),
            startTime: s(d.get('startTime')),
            endTime: s(d.get('endTime')),
            location: s(d.get('location')),
            description: s(d.get('description')),
          }))),
        () => {},
      ),
      onSnapshot(
        query(collection(db, 'activities'), where('date', '>=', addDays(today, -1))),
        (snap) => (activities = snap.docs.map((d) => toActivity(d.id, d.data()))),
        () => {},
      ),
      onSnapshot(
        query(collection(db, 'announcements'), where('status', '==', 'published')),
        (snap) =>
          (announcements = snap.docs.map((d) => ({
            id: d.id,
            title: String(d.get('title') ?? ''),
            body: s(d.get('body')),
            department: s(d.get('department')),
            showFrom: s(d.get('showFrom')),
            showUntil: s(d.get('showUntil')),
            eventDate: s(d.get('eventDate')),
            eventTime: s(d.get('eventTime')),
            venue: s(d.get('venue')),
            contact: s(d.get('contact')),
          }))),
        () => {},
      ),
      onSnapshot(
        collection(db, 'departments'),
        (snap) => {
          depts = Object.fromEntries(snap.docs.map((d) => [d.id, String(d.get('name') ?? d.id)]));
          deptNames = Object.values(depts).sort();
          showDuties();
        },
        () => {},
      ),
      onSnapshot(
        collection(db, 'birthdays'),
        (snap) => {
          birthdays = snap.docs.map((d) => ({
            personId: d.id,
            name: String(d.get('name') ?? ''),
            md: String(d.get('md') ?? ''),
          }));
          if (canGreet)
            for (const b of upcomingBirthdays(birthdays, today))
              if (!(b.personId in phones))
                void getDoc(doc(db, 'people', b.personId))
                  .then((p) => (phones = { ...phones, [b.personId]: (p.get('phone') as string | null) ?? null }))
                  .catch(() => {});
        },
        () => {},
      ),
      onSnapshot(
        doc(db, 'config', 'meetings'),
        (snap) => {
          const list = (snap.get('meetings') as Meeting[] | undefined)?.filter((m) => !m.hidden);
          if (list?.length) meetings = list;
        },
        () => {},
      ),
      onSnapshot(
        query(collection(db, 'roster'), where('personId', '==', personId)),
        (snap) => {
          rosterRows = snap.docs.map((d) => ({
            id: d.id,
            deptId: String(d.get('deptId') ?? ''),
            role: s(d.get('role')),
            active: d.get('active') !== false,
          }));
          showDuties();
        },
        () => {},
      ),
    );
  }
  void start();
  onDestroy(() => stops.forEach((x) => x()));
</script>

<div class="home">
  <section class="hero" aria-labelledby="who">
    <div class="hero-text">
      <h2 id="who">{greeting}, {first}</h2>
      <p class="date">{long(today)}{sabbath ? ` · ${sabbath}` : ''}</p>
      {#if fasting}<p class="fast"><Icon name="care" size={18} /> <span>{fasting}</span></p>{/if}
    </div>
    <img class="crest" src="/logo-256.png" alt="" width="56" height="56" />
    <div class="hero-meta">
      <span class="pill" title="Your roles in the app">
        <span class="visually-hidden">Your roles in the app: </span><span data-testid="roles">{roleLabels}</span>
      </span>
      {#each duties as d (d.id)}<span class="pill"><b>{d.role ?? 'Member'}</b> · {d.dept}</span>{/each}
    </div>
  </section>

  {#if shortcuts.length}
    <nav class="quick" aria-label="Shortcuts">
      {#each shortcuts as [t, label] (t)}
        <button onclick={() => ongo(t)}>
          <span class="qi"><Icon name={t} size={24} /></span>
          {label}
        </button>
      {/each}
    </nav>
  {/if}

  <TodayCard {uid} {elder} name={name || fallbackName} />

  <!-- Everyone: what waits for them, and news of their own requests (any member may ask through a plan). -->
  <WaitingCard {uid} {roles} {personId} {ongo} name={name || fallbackName} />

  {#if elder}
    <AfterService {notes} {ongo} onnotes={(date, service) => edit('notes', null, { date, service })} />
    <div class="elder" role="group" aria-label="For Elders">
      <button class="btn btn-tonal" onclick={() => edit('notes')}>+ Service notes</button>
      {#if !nowAnnouncements.length}<button class="btn btn-tonal" onclick={() => edit('announcement')}>
          + Announcement
        </button>{/if}
    </div>
  {/if}

  <div class="cols">
    <TodayWord {onbible} {ongo} />
    {#each shownNotes as n (n.id)}
      <section class="panel" aria-label="Service notes">
        <p class="kind">Service notes</p>
        <h3>
          {n.service} · {short(n.date)}
          {#if n.leadersOnly}<span class="tag">Leaders only</span>{/if}
          {#if elder}<button class="btn small" onclick={() => edit('notes', n.id, n)}>Edit</button>{/if}
        </h3>
        {#if n.sermonTitle}<p class="sermon">“{n.sermonTitle}”</p>{/if}
        {#if n.preacher}<p class="muted"><b>Preacher:</b> {n.preacher}</p>{/if}
        {#if n.bigIdea}<p class="idea">{n.bigIdea}</p>{/if}
        {#if n.readings}
          <p class="readings">
            <b>Readings:</b>
            {#each readingRefs(n.readings) as r, i (i)}
              {#if r.ref}
                <button class="link" onclick={() => onbible(r.ref!)} aria-label="Read {r.label}">
                  <Icon name="bible" size={16} />
                  {r.label}
                </button>
              {:else}<span>{r.label}</span>{/if}
            {/each}
          </p>
        {/if}
        {#if n.prayerPoints}
          <p><b>Prayer points</b></p>
          <ul>
            {#each lines(n.prayerPoints) as l, i (i)}<li>{l}</li>{/each}
          </ul>
        {/if}
        {#if hasStudy(n)}
          <div class="study">
            <button class="btn small btn-primary" onclick={() => (reading = n)}>
              <Icon name="notes" size={18} /> Read the study
            </button>
            <span class="muted">{studyOf(n).minutes} min read</span>
          </div>
        {/if}
      </section>
    {/each}

    {#if nowAnnouncements.length}
      <section class="panel" aria-labelledby="ann">
        <h3 id="ann">
          Announcements
          {#if elder}<button class="btn small" onclick={() => edit('announcement')}>+ Add</button>{/if}
        </h3>
        {#each nowAnnouncements as a (a.id)}
          <article class="item">
            <b>{a.title}</b>
            {#if elder}<button class="btn small" onclick={() => edit('announcement', a.id, a)}>Edit</button>{/if}
            {#if a.body}<p>{a.body}</p>{/if}
            <p class="muted">
              {[a.department, a.eventDate && short(a.eventDate), a.eventTime, a.venue].filter(Boolean).join(' · ')}
            </p>
          </article>
        {/each}
      </section>
    {/if}

    <section class="panel" aria-labelledby="up">
      <h3 id="up">
        Upcoming programmes
        {#if elder}<button class="btn small" onclick={() => edit('event')}>+ Add</button>{/if}
      </h3>
      {#if nextEvents.length}
        {#each nextEvents as e (e.id)}
          <article class="item event">
            <div class="cal" aria-hidden="true">
              <span>
                {new Date(`${e.date}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}
              </span>
              <b>{Number(e.date.slice(8))}</b>
            </div>
            <div>
              <b>{e.title}</b>
              {#if elder && !e.linked}<button class="btn small" onclick={() => edit('event', e.id, e)}>
                  Edit
                </button>{/if}
              <p class="muted">
                {short(e.date)}{e.startTime ? ` · ${e.startTime}` : ''}{e.endDate && e.endDate !== e.date
                  ? ` to ${short(e.endDate)}`
                  : ''}{e.endTime ? ` ${e.endTime}` : ''}{e.location ? ` · ${e.location}` : ''}
              </p>
              {#if e.description}<p>{e.description}</p>{/if}
            </div>
          </article>
        {/each}
      {:else}
        <p class="muted">Nothing planned in the next two months yet.</p>
      {/if}
    </section>

    <MyPledge {personId} />
    {#if soonBirthdays.length || !mineKnown}
      <section class="panel" aria-labelledby="bd">
        <h3 id="bd">
          <Icon name="cake" size={20} />
          {soonBirthdays.length ? 'Birthdays this week' : 'Your birthday'}
        </h3>
        {#each soonBirthdays as b (b.personId)}
          {@const link = canGreet ? whatsApp(phones[b.personId] ?? null, birthdayWish(b.name)) : null}
          <div class="bday" data-testid="birthday">
            <span>
              <b>{b.name}</b>
              {#if b.inDays === 0}<span class="tag">Today <Icon name="celebrate" size={14} /></span>{:else}<span
                  class="muted"
                >
                  {b.inDays === 1 ? 'Tomorrow' : short(addDays(today, b.inDays))}
                </span>{/if}
            </span>
            {#if link}<a class="btn small" href={link} target="_blank" rel="noopener">
                <Icon name="chat" size={18} /> Greet
              </a>{/if}
          </div>
        {/each}
        {#if !mineKnown}
          <form
            class="mybday"
            class:alone={!soonBirthdays.length}
            onsubmit={(e) => {
              e.preventDefault();
              void saveMyBirthday();
            }}
          >
            <b>When is your birthday?</b> Add the day and month so the church can celebrate you.
            <div class="row">
              <select bind:value={myDay} aria-label="Day">
                <option value="">Day</option>
                {#each Array.from({ length: 31 }, (_, i) => i + 1) as d (d)}<option value={String(d)}>
                    {d}
                  </option>{/each}
              </select>
              <select bind:value={myMonth} aria-label="Month">
                <option value="">Month</option>
                {#each MONTHS as m, i (m)}<option value={String(i + 1)}>{m}</option>{/each}
              </select>
              <button class="btn" disabled={!myDay || !myMonth}>Save</button>
            </div>
          </form>
        {/if}
      </section>
    {/if}
  </div>
</div>

{#if reading}
  <StudyReader note={reading} {onbible} onclose={() => (reading = null)} />
{/if}

{#if editing}
  <HomeEditor
    kind={editing.kind}
    id={editing.id}
    initial={editing.initial}
    {today}
    {meetings}
    departments={deptNames}
    onsave={save}
    onremove={remove}
    onclose={() => (editing = null)}
  />
{/if}
{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .home {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.6rem 1rem;
    padding: 1rem 1.25rem;
    border-radius: var(--radius-lg);
    /* The header's own colour, deepening to one side (or the chosen look's own banner). */
    background: var(
      --hero-bg,
      linear-gradient(135deg, var(--c-header-bg), color-mix(in srgb, var(--c-header-bg) 62%, #4c9be8))
    );
    color: var(--hero-ink, var(--c-header-ink));
    border-bottom: var(--hero-edge, 0);
    box-shadow: var(--hero-shadow, var(--shadow-md));
  }
  /* Up to four screens that are not in the bar at the foot, one tap away. */
  .quick {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.5rem;
  }
  .quick button {
    display: grid;
    justify-items: center;
    gap: 0.3rem;
    padding: 0.6rem 0.2rem;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--c-text);
  }
  .qi {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    border-radius: 18px;
    background: var(--c-surface);
    color: var(--c-brand);
    box-shadow: var(--shadow-sm);
    transition: transform 0.12s ease;
  }
  .quick button:active .qi {
    transform: scale(0.94);
  }
  @media (hover: hover) {
    .quick button:hover .qi {
      background: var(--c-accent);
    }
  }
  @media (min-width: 1024px) {
    .quick {
      display: none;
    }
  }
  .hero-text {
    min-width: 0;
  }
  /* The church crest: round, on its own white disc in both light and dark. */
  .crest {
    flex: none;
    border-radius: 50%;
    background: #fff;
    object-fit: cover;
    box-shadow: var(--shadow-sm);
  }
  /* Roles and where the person serves, as small labels under the greeting. */
  .hero-meta {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .pill {
    padding: 0.15rem 0.65rem;
    border-radius: 999px;
    background: var(--hero-pill, rgb(255 255 255 / 0.16));
    font-size: var(--text-sm);
  }
  .idea {
    margin: 0.5rem 0;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-accent);
    font-family: var(--font-hymn);
  }
  .study {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
    margin-top: 0.75rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--c-border);
  }
  .hero h2 {
    margin: 0;
    font-size: var(--text-xl);
  }
  .date {
    margin: 0.25rem 0 0;
  }
  .fast {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0.5rem 0 0;
    font-weight: 600;
  }
  .cols {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 820px) {
    .cols {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }
  }
  /* A computer: what to do on the left, what to read on the right, under one greeting. */
  @media (min-width: 1100px) {
    .home {
      max-width: var(--measure-wide);
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
      column-gap: 1rem;
      align-items: start;
    }
    .home > :global(*) {
      grid-column: 1;
    }
    .home > .hero {
      grid-column: 1 / -1;
    }
    .home > .cols {
      grid-column: 2;
      grid-row: 2 / span 6;
      grid-template-columns: minmax(0, 1fr);
    }
    /* Nothing to do on the left (a member, an usher off duty): the reading takes the whole width. */
    .home:not(:has(> :global(:is(.today, .after, .waiting, .elder, .jobs)))) > .cols {
      grid-column: 1 / -1;
      grid-row: auto;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius-lg);
    padding: 0.85rem 1.1rem;
    box-shadow: var(--shadow-sm);
  }
  .kind {
    margin: 0 0 0.1rem;
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--c-muted);
  }
  .panel h3 {
    margin: 0 0 0.5rem;
    font-size: var(--text-lg);
  }
  .panel p {
    margin: 0.25rem 0;
  }
  .readings {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
  }
  .link {
    min-height: 36px;
    padding: 0 0.25rem;
    border: 0;
    background: none;
    color: var(--c-brand);
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }
  .sermon {
    font-size: var(--text-lg);
    font-style: italic;
  }
  .item + .item {
    border-top: 1px solid var(--c-border);
    padding-top: 0.5rem;
    margin-top: 0.5rem;
  }
  .event {
    display: flex;
    gap: 0.75rem;
  }
  .cal {
    flex: none;
    display: grid;
    place-items: center;
    width: 3.2rem;
    height: 3.2rem;
    border-radius: var(--radius);
    background: var(--c-accent);
    line-height: 1.1;
  }
  .cal span {
    font-size: 0.8rem;
    text-transform: uppercase;
    color: var(--c-brand);
  }
  .cal b {
    font-size: 1.2rem;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .panel h3 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .small {
    min-height: 36px;
    padding: 0 0.75rem;
    font-size: var(--text-sm);
  }
  .item .small {
    margin-left: 0.5rem;
  }
  .tag {
    font-size: var(--text-sm);
    font-weight: 400;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    background: var(--c-accent);
  }
  .bday {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0;
  }
  .bday + .bday {
    border-top: 1px solid var(--c-border);
  }
  .mybday {
    margin-top: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--c-border);
    font-size: var(--text-sm);
  }
  .mybday.alone {
    margin-top: 0;
    padding-top: 0;
    border-top: 0;
  }
  .mybday .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.4rem;
  }
  .mybday select {
    min-height: var(--tap);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-bg);
    padding: 0 0.5rem;
  }
  .elder {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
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
