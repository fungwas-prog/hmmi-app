<script lang="ts">
  /**
   * Who: type a few letters and choose from the address book in a list below, or type a
   * name that is not in it (a visitor). Says which: a member found, a visitor, or two people
   * with the same name that need choosing. Finds by name, the name the church uses, or the
   * end of a phone number.
   */
  import { exactPeople, findPeople } from '../../shared/people';

  interface Person {
    id: string;
    name: string;
    knownAs?: string | null;
    phone?: string | null;
    familyId?: string | null;
  }
  let {
    id,
    label,
    people,
    familyName = () => undefined,
    value = $bindable(''),
    personId = $bindable<string | null>(null),
    ambiguous = $bindable(false),
    placeholder = 'Start typing a name…',
    visitorWord = 'a visitor',
    ready = true,
  }: {
    id: string;
    label: string;
    people: readonly Person[];
    familyName?: (familyId: string) => string | undefined;
    /** What is typed (a chosen member's name, or a visitor's). */
    value?: string;
    /** The member it is: chosen from the list, or typed exactly (only one has that name). */
    personId?: string | null;
    /** Two or more people have exactly this name, and none was chosen. */
    ambiguous?: boolean;
    placeholder?: string;
    visitorWord?: string;
    /** The address book has finished loading (until then, nobody can be told apart). */
    ready?: boolean;
  } = $props();

  let chosen = $state<string | null>(null);
  let open = $state(false);
  let at = $state(0);
  let input: HTMLInputElement;
  let root: HTMLDivElement;

  const found = $derived(findPeople(people, value));
  const same = $derived(exactPeople(people, value));
  const resolved = $derived(
    chosen && people.some((p) => p.id === chosen && p.name === value.trim())
      ? chosen
      : same.length === 1
        ? same[0]!.id
        : null,
  );
  const person = $derived(people.find((p) => p.id === resolved) ?? null);
  $effect(() => {
    personId = resolved;
    ambiguous = !resolved && same.length > 1;
  });
  const shared = (p: Person) => people.filter((x) => x.name === p.name).length > 1;
  const extra = (p: Person) =>
    [
      p.knownAs && p.knownAs !== p.name ? `called ${p.knownAs}` : '',
      p.familyId ? familyName(p.familyId) : '',
      shared(p) ? p.id : '',
      p.phone ? `…${p.phone.replace(/\D/g, '').slice(-4)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

  function choose(p: Person) {
    chosen = p.id;
    value = p.name;
    open = false;
    at = 0;
  }
  function typed() {
    chosen = null;
    open = true;
    at = 0;
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' && found.length) {
      e.preventDefault();
      open = true;
      at = Math.min(at + 1, found.length - 1);
    } else if (e.key === 'ArrowUp' && found.length) {
      e.preventDefault();
      at = Math.max(at - 1, 0);
    } else if (e.key === 'Enter' && open && found[at]) {
      e.preventDefault();
      choose(found[at]!);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      open = false;
    }
  }
  export function focus() {
    input?.focus();
  }
  /** Starts again for the next person. */
  export function clear() {
    chosen = null;
    value = '';
    open = false;
  }
  const listId = $derived(`${id}-list`);
</script>

<div
  class="ps"
  data-testid="person-search"
  bind:this={root}
  onfocusout={(e) => {
    // Closes when focus leaves the field and its list (choosing from the list keeps it in).
    if (!root.contains(e.relatedTarget as Node | null)) open = false;
  }}
>
  <label for={id}>{label}</label>
  <input
    {id}
    bind:this={input}
    bind:value
    type="text"
    role="combobox"
    aria-expanded={open && found.length > 0 && !resolved}
    aria-controls={listId}
    aria-autocomplete="list"
    aria-activedescendant={open && found[at] ? `${id}-o${at}` : undefined}
    autocomplete="off"
    autocapitalize="words"
    maxlength="120"
    {placeholder}
    oninput={typed}
    onfocus={() => value.trim() && !resolved && (open = true)}
    onkeydown={key}
  />
  {#if open && found.length && !resolved}
    <ul id={listId} role="listbox" aria-label="People in the address book">
      {#each found as p, i (p.id)}
        <li id="{id}-o{i}" role="option" aria-selected={i === at} class:on={i === at}>
          <button type="button" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={() => choose(p)}>
            <b>{p.name}</b>
            {#if extra(p)}<small>{extra(p)}</small>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if value.trim()}
    {#if !ready}
      <p class="note" data-testid="person-loading">Loading the address book…</p>
    {:else if person}
      <p class="note ok" data-testid="person-found">
        ✓ In the address book{person.familyId && familyName(person.familyId) ? `: ${familyName(person.familyId)}` : ''}
      </p>
    {:else if ambiguous}
      <p class="note bad" role="alert" data-testid="person-ambiguous">
        More than one person has this name. Choose the right one from the list.
      </p>
    {:else}
      <p class="note" data-testid="person-visitor">
        {found.length ? 'Choose someone from the list, or keep this name' : 'Not in the address book'}: it will be
        recorded as {visitorWord}.
      </p>
    {/if}
  {/if}
</div>

<style>
  .ps {
    display: grid;
    gap: 0.25rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 15rem;
    overflow-y: auto;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    box-shadow: var(--shadow-sm);
  }
  li + li {
    border-top: 1px solid var(--c-border);
  }
  li button {
    display: grid;
    width: 100%;
    min-height: var(--tap);
    padding: 0.4rem 0.7rem;
    border: 0;
    background: none;
    text-align: left;
    font: inherit;
    color: inherit;
    cursor: pointer;
    align-content: center;
  }
  li.on button,
  li button:hover {
    background: var(--c-accent);
  }
  li small {
    color: var(--c-muted);
  }
  .note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .note.ok {
    color: var(--c-ok);
  }
  .note.bad {
    color: var(--c-bad);
  }
</style>
