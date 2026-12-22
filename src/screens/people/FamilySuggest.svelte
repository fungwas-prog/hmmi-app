<script lang="ts">
  /** Families to suggest (shared/families.ts): tick those who belong, and they are put in it. */
  import Modal from '../../lib/Modal.svelte';
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { PeopleData, RollEntry } from '../../lib/data/people.svelte';
  import type { FamilySuggestion } from '../../../shared/families';
  import { createFamily, setFamily } from './actions';

  let {
    data,
    sync,
    list,
    onhide,
    onopen,
    onclose,
  }: {
    data: PeopleData;
    sync: SyncEngine;
    list: FamilySuggestion<RollEntry>[];
    /** Not a family: not suggested again on this phone. */
    onhide: (key: string) => void;
    onopen: (familyId: string) => void;
    onclose: (msg?: string) => void;
  } = $props();

  // Nobody is ticked to begin with: a shared surname is not always a family.
  let ticked = $state<Record<string, boolean>>({});
  let busy = $state('');
  let made = $state<{ id: string; name: string; n: number } | null>(null);
  const chosen = (s: FamilySuggestion<RollEntry>) => s.people.filter((p) => ticked[`${s.key}/${p.id}`]);
  const already = (id: string | null) => (id ? data.people.filter((p) => p.familyId === id).map((p) => p.name) : []);

  async function join(s: FamilySuggestion<RollEntry>) {
    const who = chosen(s);
    busy = s.key;
    const id = s.familyId ?? (await createFamily(sync, s.name));
    for (const p of who) await setFamily(sync, p, id, p.familyRole);
    made = { id, name: s.name, n: who.length };
    busy = '';
  }
</script>

<Modal title="Families to suggest ({list.length})" onclose={() => onclose()}>
  <p class="muted">
    People with no family yet who share a surname, or are linked in the family tree. Tick only those who live as one
    family; the rest stay as they are.
  </p>
  {#if made}
    <p class="made" role="status">
      ✓ {made.n} added to {made.name}.
      <button class="btn small" onclick={() => onopen(made!.id)}>Set who is who</button>
    </p>
  {/if}
  {#each list as s (s.key)}
    <section class="sug" data-testid="family-suggestion">
      <h3>
        {s.name}{#if !s.familyId}<span class="tag">New</span>{/if}
      </h3>
      <p class="muted">
        {s.why === 'tree' ? 'Linked in the family tree.' : 'Same surname.'}
        {#if already(s.familyId).length}In it now: {already(s.familyId).join(', ')}.{/if}
      </p>
      {#each s.people as p (p.id)}
        <label class="who">
          <input type="checkbox" bind:checked={ticked[`${s.key}/${p.id}`]} />
          {p.name}{#if p.knownAs}<span class="muted"> · {p.knownAs}</span>{/if}
        </label>
      {/each}
      <div class="acts">
        <button
          class="btn btn-primary small"
          disabled={!!busy || chosen(s).length < (s.familyId ? 1 : 2)}
          onclick={() => join(s)}
        >
          {s.familyId ? `Add to ${s.name}` : `Create ${s.name}`}
        </button>
        <button class="btn small" onclick={() => onhide(s.key)} aria-label="Not one family: {s.name}">
          Not one family
        </button>
      </div>
    </section>
  {:else}
    <p>Nothing more to suggest.</p>
  {/each}
</Modal>

<style>
  .muted {
    color: var(--c-muted);
    margin: 0 0 0.5rem;
  }
  .made {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    color: var(--c-ok);
    font-weight: 600;
  }
  .sug {
    border-top: 1px solid var(--c-border);
    padding: 0.7rem 0;
  }
  h3 {
    margin: 0;
    font-size: var(--text-base);
  }
  .tag {
    margin-left: 0.4rem;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: var(--c-accent);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .who {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: var(--tap);
  }
  .who input {
    width: 1.3rem;
    height: 1.3rem;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
</style>
