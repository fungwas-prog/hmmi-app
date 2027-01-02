<script lang="ts">
  import { listeners } from '../../lib/listeners';
  import { backTabs } from '../../lib/backTabs.svelte';
  import Loading from '../../lib/Loading.svelte';
  import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { rollUsable } from '../../lib/data/roll';
  import {
    addDays,
    churchDate,
    DEFAULT_MEETINGS,
    heldOn,
    serviceId,
    serviceOn,
    takesAttendance,
    weekStart,
    type Meeting,
  } from '../../../shared/attendance';
  import { asMeeting, toActivity, type Activity } from '../../../shared/activities';
  import { missed } from '../../../shared/after';
  import { nextServices } from '../../../shared/duties';
  import { onRoll } from '../../../shared/people';
  import {
    TEMPLATES,
    gatheringOf,
    thanks,
    thanksWhy,
    type ThanksFacts,
    birthdaysSoon,
    dayWords,
    fill,
    messageId,
    whatsApp,
    type Audience,
  } from '../../../shared/messages';

  let { uid, limited = false }: { uid: string; limited?: boolean } = $props();

  interface Person {
    id: string;
    name: string;
    phone: string | null;
    kind: string;
    status: string;
  }

  const today = churchDate(Date.now());
  const KEY = 'hmmi:messages';
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<Audience, string>>;
    } catch {
      return {};
    }
  })();

  // Their own wording is kept; the church's old wording (always "today") gives way to the new.
  const keep = (a: Audience) => {
    const mine = saved[a];
    return !mine || mine === TEMPLATES[a].replace('{day}', 'today') ? TEMPLATES[a] : mine;
  };

  let people = $state<Person[]>([]);
  let ready = $state(false);
  let meetings = $state<Meeting[]>(DEFAULT_MEETINGS);
  let activities = $state<Activity[]>([]);
  // Opened from Home's list after a service: that service, and who to write to.
  const asked = (() => {
    try {
      const x = JSON.parse(sessionStorage.getItem('hmmi:messages-open') ?? 'null');
      sessionStorage.removeItem('hmmi:messages-open');
      return x as { date: string; slug: string; audience: Audience } | null;
    } catch {
      return null;
    }
  })();
  let date = $state(asked?.date ?? today);
  // Opens on the last service with attendance, until the person chooses a date or a service.
  let chosen = !!asked;
  let looking = $state(true);
  let slug = $state(asked?.slug ?? '');
  let audience = $state<Audience>(asked?.audience ?? 'came');
  // The phone's Back returns to the tab one was on before.
  backTabs(
    () => audience,
    (v) => (audience = v),
  );
  let templates = $state<Record<Audience, string>>({
    came: keep('came'),
    missed: keep('missed'),
    birthday: keep('birthday'),
  });
  // Birthdays in the next seven days (day and month only are kept), from the same list Home uses.
  let born = $state<{ id: string; md: string }[]>([]);
  void getDb()
    .then((db) => getDocs(collection(db, 'birthdays')))
    .then((snap) => (born = snap.docs.map((d) => ({ id: d.id, md: String(d.get('md') ?? '') }))))
    .catch(() => {});
  const soon = $derived(birthdaysSoon(born, today));
  const birthdayOf = (id: string) => soon.find((b) => b.id === id)?.date ?? '';
  let marks = $state<Record<string, string>>({});
  let sent = $state<Set<string>>(new Set());
  const stops = listeners();
  const serviceStops = listeners();

  // A programme with its own attendance (an overnight, a brick piling), on its own date.
  const programmes = $derived(activities.filter((a) => a.date === date).map(asMeeting));
  const options = $derived([...programmes, ...meetings]);
  const meeting = $derived(options.find((m) => m.slug === slug) ?? options[0]!);
  // (Birthday greetings are kept by the week, so nobody is greeted twice.)
  const svc = $derived(
    audience === 'birthday' ? serviceId(weekStart(today), 'birthdays') : serviceId(date, meeting.slug),
  );
  const day = $derived(dayWords(date, today));
  const list = $derived(
    (audience === 'birthday'
      ? soon.map((b) => people.find((p) => p.id === b.id)).filter((p): p is Person => !!p)
      : audience === 'came'
        ? people.filter((p) => marks[p.id] === 'present')
        : // Members not checked in (those marked away gave a reason, so are left out).
          people.filter((p) => p.kind === 'member' && p.status === 'active' && missed(marks[p.id]))
    )
      // Those who can be sent a message come first; those with no number are together at the end.
      .map((p, i) => ({ p, i, no: whatsApp(p.phone, '') ? 0 : 1 }))
      .sort((a, b) => a.no - b.no || a.i - b.i)
      .map((x) => x.p),
  );
  // ---- A thank-you that fits each person (first visit, back after a while, a job they did).
  let smart = $state(localStorage.getItem('hmmi:messages-smart') !== 'off');
  function setSmart(on: boolean) {
    smart = on;
    localStorage.setItem('hmmi:messages-smart', on ? 'on' : 'off');
  }
  // When each person was last here before this gathering (the ten weeks before it are looked at).
  let before = $state<Record<string, string>>({});
  let beforeFor = '';
  $effect(() => {
    const d = date;
    if (audience !== 'came' || !smart || beforeFor === d) return;
    beforeFor = d;
    before = {};
    void getDb()
      .then((db) =>
        getDocs(
          query(
            collection(db, 'attendance'),
            where('serviceDate', '>=', addDays(d, -70)),
            where('serviceDate', '<', d),
          ),
        ),
      )
      .then((snap) => {
        if (beforeFor !== d) return;
        const last: Record<string, string> = {};
        for (const a of snap.docs) {
          if (a.get('state') !== 'present') continue;
          const id = String(a.get('personId'));
          const on = String(a.get('serviceDate'));
          if (!last[id] || on > last[id]) last[id] = on;
        }
        before = last;
      })
      .catch(() => {});
  });
  const activity = $derived(activities.find((a) => a.date === date && asMeeting(a).slug === meeting.slug));
  const context = $derived.by(() => {
    const nx = nextServices(meetings, addDays(today, 1))[0];
    return {
      service: meeting.name,
      day,
      kind: gatheringOf(meeting.name, {
        regular: !activity,
        startTime: activity?.startTime,
        endTime: activity?.endTime,
      }),
      next: nx
        ? `${nx.meeting.name} on ${new Date(`${nx.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}`
        : '',
    };
  });
  const factsOf = (p: Person): ThanksFacts => {
    const last = before[p.id];
    const weeks = last
      ? Math.floor((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${last}T12:00:00Z`)) / 604_800_000)
      : 0;
    return {
      id: p.id,
      name: p.name,
      visitor: p.kind !== 'member',
      // (Nothing in the ten weeks before: a visitor is taken as new; a member as back after a while.)
      firstTime: !last && p.kind !== 'member',
      weeksAway: last ? (weeks >= 3 ? weeks : 0) : p.kind === 'member' ? 10 : 0,
      job: activity?.jobs?.[p.id] ?? '',
    };
  };
  const fitted = $derived(audience === 'came' && smart);
  const textFor = (p: Person) =>
    fitted ? thanks(factsOf(p), context) : fill(templates[audience], p.name, meeting.name, day);
  const done = $derived(list.filter((p) => sent.has(p.id)).length);
  const withPhone = $derived(list.filter((p) => whatsApp(p.phone, '')).length);
  const preview = $derived(fill(templates[audience], list[0]?.name ?? 'Mwansa Banda', meeting.name, day));
  // Up to three of the fitted messages that differ, to see how they read.
  const samples = $derived.by(() => {
    const out: { p: Person; why: string }[] = [];
    for (const p of list) {
      const why = thanksWhy(factsOf(p)) || 'Usual';
      if (out.some((x) => x.why === why)) continue;
      out.push({ p, why });
      if (out.length === 3) break;
    }
    return out;
  });

  async function start() {
    const db = await getDb();
    stops.push(
      onSnapshot(collection(db, 'people'), { includeMetadataChanges: true }, (snap) => {
        if (!rollUsable(snap)) return;
        people = snap.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d) => ({
            id: d.id,
            name: String(d.get('name') ?? ''),
            phone: (d.get('phone') as string | null) ?? null,
            kind: String(d.get('kind') ?? 'member'),
            status: String(d.get('status') ?? 'active'),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        ready = true;
      }),
      onSnapshot(
        collection(db, 'activities'),
        (snap) => (activities = snap.docs.map((d) => toActivity(d.id, d.data()))),
        () => {},
      ),
      onSnapshot(
        doc(db, 'config', 'meetings'),
        (snap) => {
          const m = (snap.get('meetings') as Meeting[] | undefined)?.filter((x) => !x.hidden && takesAttendance(x));
          if (m?.length) meetings = m;
        },
        () => {},
      ),
    );
  }
  void start();

  async function lastService() {
    try {
      const last = await getDocs(
        query(
          collection(await getDb(), 'attendance'),
          where('serviceDate', '<=', today),
          orderBy('serviceDate', 'desc'),
          limit(30),
        ),
      );
      const id = last.docs.find((d) => d.get('state') === 'present')?.get('serviceId') as string | undefined;
      const [d, s] = id?.split('~') ?? [];
      if (d && !chosen) {
        date = d;
        if (s) slug = s;
      }
    } catch {
      // No connection yet: it stays on today.
    }
    looking = false;
  }
  void lastService();

  // The chosen service's attendance and messages already sent.
  $effect(() => {
    const id = svc;
    serviceStops.clear();
    marks = {};
    sent = new Set();
    void getDb().then((db) => {
      if (id !== svc) return;
      serviceStops.push(
        onSnapshot(
          query(collection(db, 'attendance'), where('serviceId', '==', id)),
          (snap) => (marks = Object.fromEntries(snap.docs.map((d) => [d.get('personId'), d.get('state')]))),
          () => {},
        ),
        onSnapshot(
          query(collection(db, 'messageLog'), where('serviceId', '==', id)),
          (snap) => (sent = new Set(snap.docs.map((d) => String(d.get('personId'))))),
          () => {},
        ),
      );
    });
  });

  // Default to the meeting held that day.
  $effect(() => {
    const d = date;
    // A programme's own service, until the list of programmes has arrived.
    if (asked && d === asked.date && slug === asked.slug && !activities.length) return;
    if (!options.some((m) => m.slug === slug && heldOn(m, d)))
      slug = (serviceOn(meetings, d) ?? options[0])?.slug ?? '';
  });

  function saveTemplate() {
    localStorage.setItem(KEY, JSON.stringify(templates));
  }
  // The words that are filled in, as buttons.
  const FILL = [
    ['{name}', 'Name', 'Each person’s first name'],
    ['{service}', 'Service', 'The service, e.g. Sabbath Service'],
    ['{day}', 'Day', '“today” or “on Saturday”'],
    ['{church}', 'Church', 'HMMI'],
  ] as const;
  let box = $state<HTMLTextAreaElement>();
  function insert(word: string) {
    const t = templates[audience];
    const at = box?.selectionStart ?? t.length;
    const end = box?.selectionEnd ?? at;
    templates[audience] = t.slice(0, at) + word + t.slice(end);
    saveTemplate();
    // The cursor goes after the new word, ready to carry on typing.
    queueMicrotask(() => {
      box?.focus();
      box?.setSelectionRange(at + word.length, at + word.length);
    });
  }
  function reset() {
    templates[audience] = TEMPLATES[audience];
    saveTemplate();
  }

  async function record(p: Person) {
    sent = new Set([...sent, p.id]);
    const sync = await syncFor(uid);
    await sync.submit({
      path: `messageLog/${messageId(svc, p.id)}`,
      data: { serviceId: svc, personId: p.id, channel: 'whatsapp', audience },
      byFields: ['by'],
      stamp: ['sentAt'],
      label: `WhatsApp to ${p.name}`,
    });
  }
</script>

<section class="messages" aria-labelledby="msg-title">
  <h2 id="msg-title" class="visually-hidden">Messages</h2>
  <div class="bar">
    <label>Date <input type="date" bind:value={date} max={today} oninput={() => (chosen = true)} /></label>
    <label>
      Service
      <select bind:value={slug} onchange={() => (chosen = true)}>
        {#each options as m (m.slug)}<option value={m.slug}>{m.name}</option>{/each}
      </select>
    </label>
    <div class="segs fit" role="tablist" aria-label="Who">
      <button
        role="tab"
        aria-selected={audience === 'came'}
        class:on={audience === 'came'}
        onclick={() => (audience = 'came')}
      >
        Thank those who came
      </button>
      {#if !limited}
        <button
          role="tab"
          aria-selected={audience === 'missed'}
          class:on={audience === 'missed'}
          onclick={() => (audience = 'missed')}
        >
          Check on members who missed
        </button>
        <button
          role="tab"
          aria-selected={audience === 'birthday'}
          class:on={audience === 'birthday'}
          onclick={() => (audience = 'birthday')}
        >
          Birthdays this week{soon.length ? ` (${soon.length})` : ''}
        </button>
      {/if}
    </div>
  </div>

  <section class="panel" aria-labelledby="tpl-title">
    <h3 id="tpl-title">Message</h3>
    {#if audience === 'came'}
      <label class="fit">
        <input type="checkbox" checked={smart} onchange={(e) => setSmart(e.currentTarget.checked)} />
        Fit each message to the person and the gathering
      </label>
    {/if}
    {#if fitted}
      <p class="muted">
        Each person gets their own words: a first-time visitor is welcomed, someone back after a while is told they were
        missed, someone who had a job is thanked for it. A night of prayer and a day of work at church are thanked as
        what they were, and each message invites them to the next meeting.
      </p>
      {#each samples as s (s.p.id)}
        <p class="sample" data-testid="msg-sample"><span class="tag">{s.why}</span> {textFor(s.p)}</p>
      {:else}
        <p class="muted">The messages show here once people are checked in.</p>
      {/each}
    {:else}
      <textarea bind:this={box} bind:value={templates[audience]} oninput={saveTemplate} rows="3" aria-label="Message"
      ></textarea>
      <!-- Words the app fills in for each person: tap one to put it where the cursor is. -->
      <div class="fill" role="group" aria-label="Add a word the app fills in">
        {#each FILL as [word, label, means] (word)}
          <button class="btn small" title={means} onclick={() => insert(word)}>+ {label}</button>
        {/each}
        <button class="btn small btn-quiet" onclick={reset}>Use the usual message</button>
      </div>
      <p class="muted">A word in curly brackets, such as {'{name}'}, is filled in for each person.</p>
      <p><b>Preview:</b> {preview}</p>
    {/if}
  </section>

  <section class="panel" aria-labelledby="ppl-title">
    <h3 id="ppl-title">
      {audience === 'birthday' ? 'Birthdays in the next 7 days' : audience === 'came' ? 'Came' : 'Missed'} ({list.length})
      · {done} of {withPhone} sent on WhatsApp
    </h3>
    <p class="muted">
      Tap WhatsApp beside each name: it opens with the message ready from your own WhatsApp; tap send, then come back. A
      ✓ shows who has had it, so nobody gets it twice.
    </p>
    {#if !ready || looking}
      <Loading label="Opening the roll…" />
    {:else if !list.length}
      <p class="muted">
        {audience === 'birthday'
          ? 'No birthday on record in the next seven days. Birthdays come from each person’s details (day and month).'
          : audience === 'came'
            ? `Nobody is checked in for the ${meeting.name} on this day.`
            : 'Every member is accounted for.'}
      </p>
    {/if}
    {#each list as p (p.id)}
      {@const link = whatsApp(p.phone, textFor(p))}
      {@const why = fitted ? thanksWhy(factsOf(p)) : ''}
      <div class="row" data-testid="msg-row">
        <div>
          <b>{p.name}</b>
          <div class="muted">
            {audience === 'birthday'
              ? `${birthdayOf(p.id) === today ? 'Today' : dayWords(birthdayOf(p.id), today).replace(/^on /, '')} · `
              : ''}{p.phone ?? 'No phone on record'}
          </div>
          {#if why}<span class="tag" data-testid="msg-why">{why}</span>{/if}
        </div>
        {#if link}
          <a
            class="btn small"
            class:done={sent.has(p.id)}
            href={link}
            target="_blank"
            rel="noopener"
            onclick={() => record(p)}
          >
            {sent.has(p.id) ? '✓ WhatsApp' : 'WhatsApp ↗'}
          </a>
        {/if}
      </div>
    {/each}
  </section>
</section>

<style>
  .fit {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-weight: 600;
    margin-bottom: 0.4rem;
  }
  .sample {
    margin: 0.5rem 0 0;
    padding: 0.5rem 0.7rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .sample .tag {
    background: var(--c-surface);
    margin-right: 0.3rem;
  }
  .messages {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  /* A computer: the message on the left stays in view while the names scroll on the right. */
  @media (min-width: 1100px) {
    .messages {
      max-width: var(--measure-wide);
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
      grid-template-rows: auto auto 1fr;
      column-gap: 1rem;
      align-items: start;
    }
    .messages > .bar,
    .messages > .panel:first-of-type {
      grid-column: 1;
    }
    .messages > .panel:last-of-type {
      grid-column: 2;
      grid-row: 1 / span 3;
    }
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: end;
  }
  .bar label {
    display: grid;
    gap: 0.2rem;
    font-size: var(--text-sm);
  }
  .bar input,
  .bar select {
    min-height: var(--tap);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    padding: 0 0.5rem;
  }
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.75rem 1rem;
  }
  .panel h3 {
    margin: 0 0 0.4rem;
    font-size: var(--text-lg);
  }
  textarea {
    width: 100%;
    padding: 0.5rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    font: inherit;
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    padding: 0.5rem 0;
    border-top: 1px solid var(--c-border);
  }
  .small {
    text-decoration: none;
    color: inherit;
    white-space: nowrap;
  }
  .done {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .fill {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.4rem 0;
  }
  .muted {
    margin: 0.2rem 0;
  }
</style>
