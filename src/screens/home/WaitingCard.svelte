<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  /** Home's "Waiting for you": expense steps and care requests for this person's role, and news on their own requests. */
  import { onDestroy, untrack } from 'svelte';
  import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { moneyToConfirm } from '../../lib/confirm';
  import { churchDate } from '../../../shared/attendance';
  import { toRequest as toExpense } from '../../lib/data/expenses.svelte';
  import { toRequest as toCare } from '../../lib/data/care.svelte';
  import {
    careLines,
    expenseLines,
    moneyLines,
    newsLines,
    plannerLines,
    visitLines,
    type PlannedVisit,
  } from '../../../shared/waiting';
  import { addDays } from '../../../shared/attendance';
  import type { MyJob } from '../../../shared/cards';
  import { kindsHandled, type CareRequest } from '../../../shared/care';
  import type { ExpenseRequest, RequestStatus } from '../../../shared/expenses';
  import { isCare, isElder, isTreasurer, type Role, type Tab } from '../../../shared/roles';

  let {
    uid,
    roles,
    ongo,
    name = '',
    personId = '',
  }: { uid: string; roles: Role[]; ongo: (t: Tab) => void; name?: string; personId?: string } = $props();

  const KEY = untrack(() => `hmmi:seen-requests:${uid}`);
  let all = $state<ExpenseRequest[]>([]);
  let mine = $state<ExpenseRequest[]>([]);
  let care = $state<CareRequest[]>([]);
  let visits = $state<PlannedVisit[]>([]);
  // Money received that this person may confirm (Elders, Treasurers, and witnesses to a count).
  let money = $state(0);
  void moneyToConfirm().then((m) => (money = m?.length ?? 0));
  const today = churchDate(Date.now());
  let seen = $state<Record<string, RequestStatus>>(
    (() => {
      try {
        return JSON.parse(localStorage.getItem(KEY) ?? '{}');
      } catch {
        return {};
      }
    })(),
  );
  // Their own cards in the Planner: read once the page itself is up.
  let jobs = $state<MyJob[]>([]);
  let later = $state(false);
  const soon = setTimeout(() => (later = true), 600);
  const stops: Unsubscribe[] = [];

  const lines = $derived([
    ...visitLines(visits, today, addDays(today, 1), name),
    ...plannerLines(jobs, today),
    ...moneyLines(money),
    ...expenseLines(all, uid, roles),
    ...careLines(care, uid, roles),
  ]);
  const news = $derived(newsLines(mine, seen));

  function save(next: Record<string, RequestStatus>) {
    seen = next;
    localStorage.setItem(KEY, JSON.stringify(next));
  }
  function dismiss() {
    save({ ...seen, ...Object.fromEntries(mine.map((r) => [r.id, r.status])) });
  }

  async function start() {
    const db = await getDb();
    const expenses = collection(db, 'expenseRequests');
    if (isTreasurer(roles) || isElder(roles))
      stops.push(
        onSnapshot(
          expenses,
          (snap) => (all = snap.docs.map((d) => toExpense(d.id, d.data()))),
          () => {},
        ),
      );
    // Anyone may follow their own requests (a member who keeps a plan's budget asks too).
    stops.push(
      onSnapshot(
        query(expenses, where('requestedBy', '==', uid)),
        (snap) => {
          mine = snap.docs.map((d) => toExpense(d.id, d.data()));
          // A request this phone has not seen before: news if it moved on within the
          // last 30 days (it started as submitted); older ones are the baseline.
          const since = churchDate(Date.now() - 30 * 86_400_000);
          const fresh = mine.filter((r) => !(r.id in seen));
          if (fresh.length)
            save({
              ...seen,
              ...Object.fromEntries(fresh.map((r) => [r.id, r.date >= since ? 'submitted' : r.status])),
            });
        },
        () => {},
      ),
    );
    // Care requests, as the rules let each team read them.
    const col = collection(db, 'careRequests');
    const q = isElder(roles)
      ? col
      : isCare(roles)
        ? query(col, where('private', '==', false))
        : kindsHandled(roles).length
          ? query(col, where('private', '==', false), where('kind', '==', 'help'))
          : null;
    // Planned visits and follow-ups, for the visitation team and Elders.
    if (isCare(roles))
      stops.push(
        onSnapshot(
          query(collection(db, 'careVisits'), where('date', '>=', addDays(today, -60))),
          (snap) =>
            (visits = snap.docs.map((d) => ({
              id: d.id,
              name: String(d.get('name') ?? ''),
              how: String(d.get('how') ?? 'home'),
              date: String(d.get('date') ?? ''),
              time: (d.get('time') as string | null) ?? null,
              who: String(d.get('who') ?? ''),
              status: String(d.get('status') ?? 'planned'),
              followUp: (d.get('followUp') as string | null) ?? null,
            }))),
          () => {},
        ),
      );
    if (q)
      stops.push(
        onSnapshot(
          q,
          (snap) => (care = snap.docs.map((d) => toCare(d.id, d.data()))),
          () => {},
        ),
      );
  }
  void start();
  onDestroy(() => {
    clearTimeout(soon);
    stops.forEach((s) => s());
  });
</script>

{#if later && personId}
  {#await import('./PlannerJobs.svelte') then { default: PlannerJobs }}
    <PlannerJobs {uid} {roles} {personId} onjobs={(j) => (jobs = j)} />
  {/await}
{/if}

{#if lines.length || news.length}
  <section class="waiting" class:act={lines.length > 0} aria-labelledby="wait-title" data-testid="waiting">
    <h2 id="wait-title">
      Waiting for you
      <span class="badge">{lines.length + news.length}</span>
    </h2>
    <ul>
      {#each lines as l (l.key)}
        <li>
          <button
            class="line"
            onclick={() => {
              if (l.key.startsWith('visit-')) sessionStorage.setItem('hmmi:care-view', 'visits');
              // Paying is done in Finance › Payments.
              if (l.key.startsWith('plan-')) sessionStorage.setItem('hmmi:cards', JSON.stringify({ view: 'mine' }));
              if (l.key === 'exp-pay') sessionStorage.setItem('hmmi:finance-view', 'payments');
              ongo(l.tab);
            }}
          >
            <Icon name={l.icon} size={20} />
            <span>{l.text}</span>
            <span class="go" aria-hidden="true">›</span>
          </button>
        </li>
      {/each}
      {#each news as n (n.id)}
        <li class="news" class:bad={n.status === 'rejected'}>
          <button class="line" onclick={() => ongo('expenses')}>
            {#if n.status === 'paid'}<Icon name="cash" size={20} />{:else}<span aria-hidden="true">
                {n.status === 'rejected' ? '✗' : '✓'}
              </span>{/if}
            <span>Your request — {n.text}</span>
            <span class="go" aria-hidden="true">›</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if news.length}<button class="link" onclick={dismiss}>Mark news as read</button>{/if}
  </section>
{/if}

<style>
  .waiting {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-left: 4px solid var(--c-brand);
    border-radius: var(--radius-lg);
    padding: 0.85rem 1.1rem;
    box-shadow: var(--shadow-sm);
  }
  /* Something needs this person: amber, so it stands out from news and birthdays. */
  .waiting.act {
    border-left-color: var(--c-wait);
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0 0 0.35rem;
    font-size: var(--text-lg);
  }
  .badge {
    font-variant-numeric: lining-nums tabular-nums;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.6rem;
    height: 1.6rem;
    padding: 0 0.45rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--c-wait) 22%, transparent);
    color: var(--c-text);
    font-size: var(--text-sm);
    font-weight: 700;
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
    border-radius: 6px;
    cursor: pointer;
    transition: background-color 0.12s ease;
  }
  @media (hover: hover) {
    .line:hover {
      background: var(--c-surface-hover);
    }
  }
  li:first-child .line {
    border-top: 0;
  }
  /* (One plain face in every look, so the arrow keeps its shape and height.) */
  .go {
    margin-left: auto;
    color: var(--c-muted);
    font:
      400 1.3rem/1 system-ui,
      sans-serif;
  }
  .news .line {
    color: var(--c-ok);
  }
  .news.bad .line {
    color: var(--c-bad);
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
