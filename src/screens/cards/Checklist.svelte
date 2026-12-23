<script lang="ts">
  /** A short list inside a card (things to pack, steps to take): tick, add, remove. */
  import { listOf, listText, type Card, type ListItem } from '../../../shared/cards';
  import type { PlanDoc } from '../../../shared/planner';
  import type { CardsData } from '../../lib/data/cards.svelte';

  let { data, plan, card: c, edit }: { data: CardsData; plan: PlanDoc; card: Card; edit: boolean } = $props();

  const items = $derived(listOf(c));
  let next = $state('');
  function write(list: ListItem[]) {
    const after: Card = { ...c, d: { ...c.d }, people: c.people.map((p) => ({ ...p })) };
    const text = listText(list);
    if (text) after.d.list = text;
    else delete after.d.list;
    void data.save(plan, c, after);
  }
  function add() {
    // Several at once: one to a line, or separated by commas.
    const names = next
      .split(/[\n,]/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!names.length) return;
    write([...items, ...names.map((t) => ({ t, done: false }))]);
    next = '';
  }
</script>

<div class="list" data-testid="checklist">
  {#each items as it, i (i)}
    <div class="li" class:isdone={it.done}>
      <label>
        <input
          type="checkbox"
          checked={it.done}
          disabled={!edit}
          onchange={(e) => write(items.map((x, j) => (j === i ? { ...x, done: e.currentTarget.checked } : x)))}
        />
        <span>{it.t}</span>
      </label>
      {#if edit}
        <button
          type="button"
          class="x"
          aria-label="Remove {it.t} from the list"
          onclick={() => write(items.filter((_, j) => j !== i))}
        >
          ×
        </button>
      {/if}
    </div>
  {:else}
    {#if !edit}<p class="muted">Nothing on the list.</p>{/if}
  {/each}
  {#if edit}
    <div class="addrow">
      <input
        type="text"
        bind:value={next}
        placeholder="e.g. Extension cable, Bibles, matches"
        aria-label="Add to the list of {c.title}"
        maxlength="300"
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          }
        }}
      />
      <button type="button" class="btn sm" onclick={add}>Add</button>
    </div>
  {/if}
</div>

<style>
  .list {
    display: grid;
    gap: 0.15rem;
  }
  .li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .li label {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: var(--tap);
    cursor: pointer;
  }
  .li input {
    width: 1.35rem;
    height: 1.35rem;
    flex: none;
  }
  .li.isdone span {
    color: var(--c-muted);
    text-decoration: line-through;
  }
  .x {
    width: 40px;
    height: 40px;
    border: 0;
    background: none;
    color: var(--c-muted);
    font-size: 1.3rem;
    cursor: pointer;
  }
  .addrow {
    display: flex;
    gap: 0.4rem;
    margin-top: 0.3rem;
  }
  .addrow input {
    flex: 1;
    min-width: 0;
  }
</style>
