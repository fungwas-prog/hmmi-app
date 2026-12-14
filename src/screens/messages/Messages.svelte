<script lang="ts">
  import { onDestroy } from 'svelte';
  import { collection, doc, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
  import { getDb, getFns } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { rollUsable } from '../../lib/data/roll';
  import { churchDate, DEFAULT_MEETINGS, heldOn, serviceId, type Meeting } from '../../../shared/attendance';
  import { onRoll } from '../../../shared/people';
  import { CHURCH_EMAIL, TEMPLATES, fill, messageId, whatsApp, type Audience } from '../../../shared/messages';

  let { uid }: { uid: string } = $props();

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

  let people = $state<Person[]>([]);
  let ready = $state(false);
  let meetings = $state<Meeting[]>(DEFAULT_MEETINGS);
  let date = $state(today);
  let slug = $state('');
  let audience = $state<Audience>('came');
  let templates = $state<Record<Audience, string>>({
    came: saved.came ?? TEMPLATES.came,
    missed: saved.missed ?? TEMPLATES.missed,
  });
  let marks = $state<Record<string, string>>({});
  let sent = $state<Set<string>>(new Set());
  let emailed = $state<Set<string>>(new Set());
  let emailing = $state(false);
  let emailResult = $state('');
  const stops: Unsubscribe[] = [];
  let serviceStops: Unsubscribe[] = [];

  const meeting = $derived(meetings.find((m) => m.slug === slug) ?? meetings[0]!);
  const svc = $derived(serviceId(date, meeting.slug));
  const list = $derived(
    audience === 'came'
      ? people.filter((p) => marks[p.id] === 'present')
      : // Members not checked in (those marked away gave a reason, so are left out).
        people.filter((p) => p.kind === 'member' && p.status === 'active' && !marks[p.id]),
  );
  const done = $derived(list.filter((p) => sent.has(p.id)).length);
  const withPhone = $derived(list.filter((p) => whatsApp(p.phone, '')).length);
  const preview = $derived(fill(templates[audience], list[0]?.name ?? 'Mwansa Banda', meeting.name));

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
        doc(db, 'config', 'meetings'),
        (snap) => {
          const m = (snap.get('meetings') as Meeting[] | undefined)?.filter((x) => !x.hidden);
          if (m?.length) meetings = m;
        },
        () => {},
      ),
    );
  }
  void start();

  // The chosen service's attendance and messages already sent.
  $effect(() => {
    const id = svc;
    serviceStops.forEach((s) => s());
    serviceStops = [];
    marks = {};
    sent = new Set();
    emailed = new Set();
    emailResult = '';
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
          (snap) => {
            const by = (c: string) =>
              new Set(
                snap.docs.filter((d) => (d.get('channel') ?? 'whatsapp') === c).map((d) => String(d.get('personId'))),
              );
            sent = by('whatsapp');
            emailed = by('email');
          },
          () => {},
        ),
      );
    });
  });

  // Default to the meeting held that day.
  $effect(() => {
    const d = date;
    if (!meetings.some((m) => m.slug === slug && heldOn(m, d)))
      slug = (meetings.find((m) => m.days.length && heldOn(m, d)) ?? meetings[0])?.slug ?? '';
  });

  onDestroy(() => [...stops, ...serviceStops].forEach((s) => s()));

  function saveTemplate() {
    localStorage.setItem(KEY, JSON.stringify(templates));
  }
  function reset() {
    templates[audience] = TEMPLATES[audience];
    saveTemplate();
  }

  /** Emails everyone on the list who has an email address, from the church's Gmail. */
  async function emailAll() {
    emailing = true;
    emailResult = '';
    try {
      const { httpsCallable } = await import('firebase/functions');
      const call = httpsCallable<unknown, { sent: number; already: number; noEmail: number; failed: string[] }>(
        await getFns(),
        'sendServiceEmails',
        { timeout: 300_000 },
      );
      const { data: r } = await call({
        serviceId: svc,
        serviceName: meeting.name,
        audience,
        template: templates[audience],
        personIds: list.map((p) => p.id),
      });
      emailResult = [
        `${r.sent} email${r.sent === 1 ? '' : 's'} sent`,
        r.already ? `${r.already} had it already` : '',
        r.noEmail ? `${r.noEmail} have no email address on record` : '',
        r.failed.length ? `could not send to ${r.failed.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    } catch (e) {
      emailResult = navigator.onLine ? `Could not send: ${(e as Error).message}` : 'Sending email needs the internet.';
    } finally {
      emailing = false;
    }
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
    <label>Date <input type="date" bind:value={date} max={today} /></label>
    <label>
      Service
      <select bind:value={slug}>
        {#each meetings as m (m.slug)}<option value={m.slug}>{m.name}</option>{/each}
      </select>
    </label>
    <div class="seg" role="tablist" aria-label="Who">
      <button
        role="tab"
        aria-selected={audience === 'came'}
        class:on={audience === 'came'}
        onclick={() => (audience = 'came')}
      >
        Thank those who came
      </button>
      <button
        role="tab"
        aria-selected={audience === 'missed'}
        class:on={audience === 'missed'}
        onclick={() => (audience = 'missed')}
      >
        Check on members who missed
      </button>
    </div>
  </div>

  <section class="panel" aria-labelledby="tpl-title">
    <h3 id="tpl-title">Message</h3>
    <textarea bind:value={templates[audience]} oninput={saveTemplate} rows="3" aria-label="Message"></textarea>
    <p class="muted">
      <b>{'{name}'}</b> becomes each person's first name, <b>{'{service}'}</b> the service, <b>{'{church}'}</b> HMMI.
      <button class="link" onclick={reset}>Reset</button>
    </p>
    <p><b>Preview:</b> {preview}</p>
  </section>

  <section class="panel" aria-labelledby="ppl-title">
    <h3 id="ppl-title">
      {audience === 'came' ? 'Came' : 'Missed'} ({list.length}) · {done} of {withPhone} sent on WhatsApp
    </h3>
    <p class="muted">
      Tap WhatsApp beside each name: it opens with the message ready from your own WhatsApp; tap send, then come back. A
      ✓ shows who has had it, so nobody gets it twice.
    </p>
    {#if ready && list.length}
      <div class="email">
        <button class="btn" onclick={emailAll} disabled={emailing}>
          {emailing ? 'Sending emails…' : `✉️ Email everyone with an email address`}
        </button>
        <span class="muted">From {CHURCH_EMAIL}. {emailed.size ? `${emailed.size} emailed.` : ''}</span>
        {#if emailResult}<p role="status">{emailResult}</p>{/if}
      </div>
    {/if}
    {#if !ready}
      <p class="muted" aria-busy="true">Reading the roll…</p>
    {:else if !list.length}
      <p class="muted">
        {audience === 'came'
          ? `Nobody is checked in for the ${meeting.name} on this day.`
          : 'Every member is accounted for.'}
      </p>
    {/if}
    {#each list as p (p.id)}
      {@const link = whatsApp(p.phone, fill(templates[audience], p.name, meeting.name))}
      <div class="row" data-testid="msg-row">
        <div>
          <b>{p.name}</b>
          <div class="muted">
            {p.phone ?? 'No phone on record'}{#if emailed.has(p.id)}
              · ✓ Emailed{/if}
          </div>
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
  .messages {
    max-width: 50rem;
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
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
  .seg {
    display: flex;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .seg button {
    min-height: var(--tap);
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
    min-height: 40px;
    padding: 0 0.9rem;
    text-decoration: none;
    color: inherit;
    white-space: nowrap;
  }
  .done {
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    cursor: pointer;
  }
  .email {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin: 0.4rem 0;
  }
  .email p {
    flex-basis: 100%;
    margin: 0;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0.2rem 0;
  }
</style>
