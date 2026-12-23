<script lang="ts">
  /** Home, for Elders: what to do after the last service, until it is done (or hidden). */
  import { onDestroy } from 'svelte';
  import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { churchDate } from '../../../shared/attendance';
  import { afterSince, afterSteps, lastAttended, type AfterStep, type Attended } from '../../../shared/after';
  import { onRoll } from '../../../shared/people';
  import { whatsApp } from '../../../shared/messages';
  import type { Tab } from '../../../shared/roles';

  let {
    notes,
    ongo,
    onnotes,
  }: {
    /** The services with notes already (their ids and dates). */
    notes: { id: string; date: string; service: string }[];
    ongo: (t: Tab) => void;
    onnotes: (date: string, service: string) => void;
  } = $props();

  const today = churchDate(Date.now());
  const KEY = 'hmmi:after-hidden';
  let hidden = $state(localStorage.getItem(KEY) ?? '');
  let rows = $state<Attended[]>([]);
  let people = $state<{ id: string; phone: boolean; member: boolean }[]>([]);
  let sent = $state<string[]>([]);
  const last = $derived(lastAttended(rows, today));
  const svc = $derived(last?.id ?? '');
  const steps = $derived(
    last && people.length
      ? afterSteps(
          Object.fromEntries(rows.filter((r) => r.serviceId === last.id).map((r) => [r.personId, r.state])),
          people,
          new Set(sent),
          notes.some((n) => n.id === last.id || (n.date === last.date && n.service === last.name)),
        )
      : [],
  );
  const show = $derived(!!last && hidden !== last.id && steps.some((s) => !s.done));
  const day = (d: string) =>
    d === today
      ? 'today'
      : new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
          weekday: 'long',
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        });

  let gone = false;
  const stops: Unsubscribe[] = [];
  let logStop: Unsubscribe | undefined;
  void getDb().then((db) => {
    if (gone) return;
    stops.push(
      onSnapshot(
        query(collection(db, 'attendance'), where('serviceDate', '>=', afterSince(today))),
        (snap) =>
          (rows = snap.docs.map((d) => ({
            serviceId: String(d.get('serviceId')),
            meeting: String(d.get('meeting') ?? ''),
            personId: String(d.get('personId')),
            state: String(d.get('state')),
          }))),
        () => {},
      ),
      onSnapshot(
        collection(db, 'people'),
        (snap) =>
          (people = snap.docs
            .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
            .map((d) => ({
              id: d.id,
              phone: !!whatsApp((d.get('phone') as string | null) ?? null, ''),
              member: (d.get('kind') ?? 'member') === 'member' && (d.get('status') ?? 'active') === 'active',
            }))),
        () => {},
      ),
    );
  });
  $effect(() => {
    const id = svc;
    logStop?.();
    logStop = undefined;
    if (!id) return;
    void getDb().then((db) => {
      if (gone || id !== svc) return;
      logStop = onSnapshot(
        query(collection(db, 'messageLog'), where('serviceId', '==', id)),
        (snap) => (sent = snap.docs.map((d) => String(d.get('personId')))),
        () => {},
      );
    });
  });
  onDestroy(() => {
    gone = true;
    logStop?.();
    stops.forEach((x) => x());
  });

  function open(s: AfterStep) {
    if (s.key === 'notes') return onnotes(last!.date, last!.name);
    sessionStorage.setItem(
      'hmmi:messages-open',
      JSON.stringify({ date: last!.date, slug: last!.id.slice(11), audience: s.key }),
    );
    ongo('messages');
  }
  function hide() {
    hidden = last!.id;
    localStorage.setItem(KEY, hidden);
  }
</script>

{#if show && last}
  <section class="after" aria-labelledby="after-title" data-testid="after-service">
    <h2 id="after-title">After {last.name}, {day(last.date)}</h2>
    <ul>
      {#each steps as s (s.key)}
        <li>
          <button class="line" class:done={s.done} onclick={() => open(s)}>
            <span class="box" aria-hidden="true">{s.done ? '✓' : ''}</span>
            <span>
              {s.text}{#if s.done}<span class="visually-hidden"> (done)</span>{/if}
            </span>
            <span class="go" aria-hidden="true">›</span>
          </button>
        </li>
      {/each}
    </ul>
    <button class="link" onclick={hide}>Hide this list</button>
  </section>
{/if}

<style>
  .after {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-left: 4px solid var(--c-brand);
    border-radius: var(--radius-lg);
    padding: 0.85rem 1.1rem;
    box-shadow: var(--shadow-sm);
  }
  h2 {
    margin: 0 0 0.35rem;
    font-size: var(--text-lg);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .line {
    width: 100%;
    min-height: var(--tap);
    display: flex;
    gap: 0.6rem;
    align-items: center;
    border: 0;
    border-top: 1px solid var(--c-border);
    background: none;
    color: inherit;
    text-align: left;
    padding: 0.4rem 0.25rem;
    cursor: pointer;
  }
  li:first-child .line {
    border-top: 0;
  }
  .box {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 1.35rem;
    height: 1.35rem;
    border: 2px solid var(--c-muted);
    border-radius: 0.35rem;
    font-weight: 700;
    font-size: var(--text-sm);
  }
  .done {
    color: var(--c-muted);
  }
  .done .box {
    border-color: var(--c-ok);
    color: var(--c-ok);
  }
  /* (One plain face in every look, so the arrow keeps its shape and height.) */
  .go {
    margin-left: auto;
    color: var(--c-muted);
    font:
      400 1.3rem/1 system-ui,
      sans-serif;
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    padding: 0.3rem 0;
    cursor: pointer;
  }
</style>
