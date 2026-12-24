<script lang="ts">
  /**
   * Past events and projects, kept with the church's documents: each one's programme as it
   * ran and what was learned (from the Planner). Shown to whoever may open that event there.
   */
  import { collection, getDocs, query, where, type QuerySnapshot } from 'firebase/firestore';
  import { churchDate } from '../../../shared/attendance';
  import { Tree, cardFrom, longDate, program } from '../../../shared/cards';
  import type { PlanTask } from '../../../shared/planner';
  import { isElder, type Role } from '../../../shared/roles';
  import Modal from '../../lib/Modal.svelte';
  import { getDb } from '../../lib/firebase';

  let { roles, personId }: { roles: Role[]; personId: string } = $props();

  const today = churchDate(Date.now());
  type Past = { id: string; title: string; date: string; kind: string; theme: string };
  let past = $state<Past[]>([]);
  async function load() {
    const db = await getDb();
    const col = collection(db, 'plans');
    // An Elder sees every plan; others those open to the church or that they are on.
    const snaps: (QuerySnapshot | null)[] = await Promise.all(
      (isElder(roles)
        ? [getDocs(col)]
        : [
            getDocs(query(col, where('open', '==', true))),
            getDocs(query(col, where('memberIds', 'array-contains', personId))),
          ]
      ).map((p) => p.catch(() => null)),
    );
    const seen: Record<string, Past> = {};
    for (const s of snaps)
      for (const d of s?.docs ?? []) {
        const date = String(d.get('date') ?? '');
        const over = d.get('status') === 'done' || (d.get('kind') !== 'project' && date && date < today);
        if (over && d.get('status') !== 'cancelled')
          seen[d.id] = {
            id: d.id,
            title: String(d.get('title') ?? ''),
            date,
            kind: String(d.get('kind') ?? 'event'),
            theme: String(d.get('description') ?? ''),
          };
      }
    past = Object.values(seen).sort((a, b) => b.date.localeCompare(a.date));
  }
  void load();

  // One event's papers, read when it is opened.
  let open = $state<Past | null>(null);
  let papers = $state<{
    items: { time: string; title: string; by: string; took: number }[];
    review: [string, string][];
  } | null>(null);
  const REVIEW = [
    ['worked', 'What worked well'],
    ['didnt', 'What did not work'],
    ['change', 'What to do differently next time'],
  ] as const;
  async function show(p: Past) {
    open = p;
    papers = null;
    const db = await getDb();
    const snap = await getDocs(collection(db, `plans/${p.id}/tasks`)).catch(() => null);
    const tasks = (snap?.docs ?? []).map(
      (d) =>
        ({ due: null, done: false, whoIds: [], whoOthers: [], ...d.data(), id: d.id }) as unknown as PlanTask &
          Record<string, unknown>,
    );
    const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
    const inProgramme = (t: PlanTask) => {
      for (let x = byId[t.parentId ?? '']; x; x = byId[x.parentId ?? '']) if (x.role === 'programme') return true;
      return false;
    };
    const cards = tasks.map((t) => cardFrom(t, inProgramme(t)));
    const learned = cards.find((c) => c.d.review && !c.d.last);
    papers = {
      items: program(new Tree(cards)).items.map((i) => ({ time: i.time, title: i.title, by: i.by, took: i.took })),
      review: REVIEW.map(([k, q]) => [q, String(learned?.d[k] ?? '')] as [string, string]).filter(([, a]) => a),
    };
  }
</script>

{#if past.length}
  <section class="papers" aria-labelledby="ep-title" data-testid="event-papers">
    <h3 id="ep-title">Past events and projects</h3>
    <p class="muted">From the Planner: each one’s programme as it ran, and what was learned.</p>
    {#each past as p (p.id)}
      <button class="row" onclick={() => show(p)}>
        <span>
          <b>{p.title}</b>
          <small>
            {[p.kind === 'project' ? 'Project' : 'Event', p.date ? longDate(p.date) : '', p.theme]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </span>
        <span aria-hidden="true">›</span>
      </button>
    {/each}
  </section>
{/if}

{#if open}
  <Modal title={open.title} onclose={() => (open = null)}>
    <div class="paper">
      {#if !papers}
        <p class="muted" aria-busy="true">Opening…</p>
      {:else}
        {#if papers.review.length}
          <h4>What we learned</h4>
          {#each papers.review as [q, a] (q)}
            <p><span class="muted">{q}:</span> {a}</p>
          {/each}
        {/if}
        {#if papers.items.length}
          <h4>Programme</h4>
          <ol>
            {#each papers.items as i, n (n)}
              <li>
                <b>{i.title}</b>
                <small>{[i.time, i.by, i.took ? `took ${i.took} min` : ''].filter(Boolean).join(' · ')}</small>
              </li>
            {/each}
          </ol>
        {/if}
        {#if !papers.review.length && !papers.items.length}
          <p class="muted">Nothing was kept for this one: no programme, and no review written.</p>
        {/if}
      {/if}
    </div>
  </Modal>
{/if}

<style>
  .papers {
    margin-top: 1rem;
    display: grid;
    gap: 0.4rem;
  }
  h3,
  h4 {
    margin: 0;
  }
  h4 {
    margin-top: 0.6rem;
  }
  .muted {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    min-height: var(--tap);
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .row small,
  li small {
    display: block;
    color: var(--c-muted);
  }
  .paper {
    display: grid;
    gap: 0.35rem;
  }
  .paper p {
    margin: 0;
  }
  ol {
    margin: 0;
    padding-left: 1.3rem;
    display: grid;
    gap: 0.35rem;
  }
</style>
