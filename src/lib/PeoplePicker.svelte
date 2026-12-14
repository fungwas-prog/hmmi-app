<script lang="ts">
  /**
   * Choose people: search the roll and tap to add (several allowed), or type a name
   * that is not on the roll (a guest preacher, "Youth choir"). Gives back the ids of
   * people on the roll and the names as one line ("Joe Mwale, Ruth Banda").
   */
  import { onDestroy } from 'svelte';
  import { collection, onSnapshot, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from './firebase';
  import { onRoll } from '../../shared/people';

  let {
    label = 'Who',
    ids = $bindable<string[]>([]),
    others = $bindable<string[]>([]),
  }: { label?: string; ids?: string[]; others?: string[] } = $props();

  let roll = $state<{ id: string; name: string }[]>([]);
  let q = $state('');
  let stop: Unsubscribe | null = null;
  void getDb().then((db) => {
    stop = onSnapshot(
      collection(db, 'people'),
      (snap) =>
        (roll = snap.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d) => ({ id: d.id, name: String(d.get('name') ?? '') }))
          .sort((a, b) => a.name.localeCompare(b.name))),
      () => {},
    );
  });
  onDestroy(() => stop?.());

  const nameOf = (id: string) => roll.find((p) => p.id === id)?.name ?? '…';
  const matches = $derived.by(() => {
    const n = q.trim().toLowerCase();
    if (n.length < 2) return [];
    return roll.filter((p) => !ids.includes(p.id) && p.name.toLowerCase().includes(n)).slice(0, 6);
  });
  function add(id: string) {
    ids = [...ids, id];
    q = '';
  }
  function addOther() {
    const n = q.trim().slice(0, 80);
    if (n && !others.includes(n)) others = [...others, n];
    q = '';
  }
</script>

<div class="picker" role="group" aria-label={label}>
  <span class="lbl">{label}</span>
  <div class="chips">
    {#each ids as id (id)}
      <span class="chip">
        {nameOf(id)}<button
          type="button"
          onclick={() => (ids = ids.filter((x) => x !== id))}
          aria-label="Remove {nameOf(id)}"
        >
          ✕
        </button>
      </span>
    {/each}
    {#each others as n (n)}
      <span class="chip other">
        {n}<button type="button" onclick={() => (others = others.filter((x) => x !== n))} aria-label="Remove {n}">
          ✕
        </button>
      </span>
    {/each}
  </div>
  <input
    type="search"
    bind:value={q}
    placeholder="Type a name…"
    autocomplete="off"
    aria-label="{label}: find a person"
    onkeydown={(e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (matches[0]) add(matches[0].id);
        else addOther();
      }
    }}
  />
  {#if q.trim().length >= 2}
    <ul class="found">
      {#each matches as p (p.id)}
        <li><button type="button" onclick={() => add(p.id)}>+ {p.name}</button></li>
      {/each}
      <li><button type="button" class="other" onclick={addOther}>+ “{q.trim()}” (not in the app)</button></li>
    </ul>
  {/if}
</div>

<style>
  .picker {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .picker input {
    width: 100%;
    box-sizing: border-box;
  }
  .lbl {
    font-size: var(--text-sm);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.15rem 0.2rem 0.15rem 0.7rem;
    border-radius: 999px;
    background: var(--c-accent);
  }
  .chip.other {
    background: var(--c-surface);
    border: 1px dashed var(--c-border);
  }
  .chip button {
    border: 0;
    background: none;
    min-width: 30px;
    min-height: 30px;
    cursor: pointer;
  }
  input {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .found {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .found button {
    min-height: 38px;
    padding: 0 0.7rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-surface);
    color: inherit;
    cursor: pointer;
  }
  .found .other {
    border-style: dashed;
  }
</style>
