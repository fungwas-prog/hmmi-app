<script lang="ts">
  import { onDestroy } from 'svelte';
  import { collection, deleteDoc, doc, onSnapshot, orderBy, query, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../lib/firebase';
  import { syncFor } from '../lib/sync/index.svelte';

  let { uid }: { uid: string } = $props();

  interface Conflict {
    id: string;
    path: string;
    data: Record<string, unknown>;
    label: string;
    device: string;
    tapAt: number;
  }

  let items = $state<Conflict[]>([]);
  let stop: Unsubscribe | null = null;
  void getDb().then((db) => {
    stop = onSnapshot(query(collection(db, 'conflicts'), orderBy('tapAt', 'desc')), (snap) => {
      items = snap.docs.map((d) => ({
        id: d.id,
        path: d.get('path'),
        data: d.get('data') ?? {},
        label: d.get('label'),
        device: d.get('device'),
        tapAt: d.get('tapAt')?.toMillis?.() ?? 0,
      }));
    });
  });
  onDestroy(() => stop?.());

  const when = (ms: number) =>
    new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  /** Applies the late change under the Elder's name, then clears it from the list. */
  async function apply(c: Conflict) {
    const sync = await syncFor(uid);
    await sync.submit({ path: c.path, data: c.data, byFields: ['by'], stamp: ['updatedAt'], label: c.label });
    await dismiss(c);
  }
  async function dismiss(c: Conflict) {
    await deleteDoc(doc(await getDb(), 'conflicts', c.id));
  }
</script>

<section class="card" aria-labelledby="conflicts-title">
  <h2 id="conflicts-title">Late changes to review ({items.length})</h2>
  {#if items.length === 0}
    <p>None. A change an usher made too long after the service waits here for an Elder.</p>
  {:else}
    <p>These changes reached the database after the time allowed for ushers. Apply the ones that are right.</p>
    <ul>
      {#each items as c (c.id)}
        <li>
          <strong>{c.label}</strong>
          <span class="meta">Tapped {when(c.tapAt)} on {c.device}</span>
          <div class="row">
            <button class="btn" onclick={() => dismiss(c)}>Dismiss</button>
            <button class="btn btn-primary" onclick={() => apply(c)}>Apply</button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  h2 {
    margin: 0 0 0.5rem;
    font-size: var(--text-lg);
  }
  p {
    margin: 0 0 0.75rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  li {
    display: grid;
    gap: 0.25rem;
    padding: 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-bg);
  }
  .meta {
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .row {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
