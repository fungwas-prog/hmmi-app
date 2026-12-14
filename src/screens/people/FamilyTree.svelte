<script lang="ts">
  /**
   * A person's family tree: grandparents, parents, spouses, brothers and sisters,
   * children and grandchildren, across households. Tap a name to move the tree to
   * them. Ushers add a father, mother, spouse or child: someone on the roll, or a new
   * person (a relative who is not a member is kept off Check-In as "Family only").
   */
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { PeopleData, RollEntry } from '../../lib/data/people.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { relatives, wouldLoop, type TreePerson } from '../../../shared/tree';
  import { setLinks } from './actions';

  let {
    data,
    sync,
    personId,
    canEdit,
    onopen,
    onclose,
  }: {
    data: PeopleData;
    sync: SyncEngine;
    personId: string;
    canEdit: boolean;
    onopen?: (p: RollEntry) => void;
    onclose: () => void;
  } = $props();

  type Kind = 'father' | 'mother' | 'spouse' | 'child';
  // svelte-ignore state_referenced_locally
  let focus = $state(personId);
  let adding = $state<Kind | null>(null);
  let q = $state('');
  let newName = $state('');
  let newGender = $state<'Male' | 'Female' | ''>('');
  let member = $state(false);
  let error = $state('');

  const all = $derived(new Map<string, TreePerson & RollEntry>(data.people.map((p) => [p.id, p])));
  const me = $derived(all.get(focus));
  const rel = $derived(relatives(all, focus));
  const LABEL: Record<Kind, string> = { father: 'Father', mother: 'Mother', spouse: 'Husband or wife', child: 'Child' };

  const candidates = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return data.people.filter((p) => p.id !== focus && p.name.toLowerCase().includes(needle)).slice(0, 8);
  });

  function start(k: Kind) {
    adding = k;
    q = '';
    newName = '';
    newGender = k === 'father' ? 'Male' : k === 'mother' ? 'Female' : '';
    member = false;
    error = '';
  }

  async function link(other: RollEntry) {
    if (!me || !adding) return;
    error = '';
    if (adding === 'father' || adding === 'mother') {
      if (wouldLoop(all, focus, other.id))
        return void (error = `${other.name} cannot be a parent of their own ancestor.`);
      await setLinks(sync, me, { [`${adding}Id`]: other.id });
    } else if (adding === 'child') {
      if (wouldLoop(all, other.id, focus)) return void (error = `${me.name} is already ${other.name}'s descendant.`);
      const as = me.gender === 'Female' ? 'motherId' : 'fatherId';
      await setLinks(sync, other, { [as]: focus });
    } else {
      // Married: recorded on both people.
      if (!me.spouseIds.includes(other.id)) await setLinks(sync, me, { spouseIds: [...me.spouseIds, other.id] });
      if (!other.spouseIds.includes(focus)) await setLinks(sync, other, { spouseIds: [...other.spouseIds, focus] });
    }
    adding = null;
  }

  async function createAndLink() {
    error = '';
    if (!newName.trim()) return void (error = 'Enter the name');
    const id = `m-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
    await sync.submit({
      path: `people/${id}`,
      data: {
        name: newName.trim().slice(0, 120),
        kind: 'member',
        status: member ? 'active' : 'relative',
        familyId: null,
        phone: null,
        gender: newGender || null,
      },
      byFields: ['createdBy', 'updatedBy'],
      stamp: ['createdAt', 'updatedAt'],
      label: `Add ${newName.trim()} to the family tree`,
    });
    const created: RollEntry = {
      id,
      name: newName.trim(),
      kind: 'member',
      status: member ? 'active' : 'relative',
      familyId: null,
      familyRole: null,
      phone: null,
      gender: newGender || null,
      fatherId: null,
      motherId: null,
      spouseIds: [],
    };
    await link(created);
  }

  async function unlink(kind: 'fatherId' | 'motherId' | 'spouse' | 'child', other: RollEntry) {
    if (!me) return;
    if (kind === 'spouse') {
      await setLinks(sync, me, { spouseIds: me.spouseIds.filter((x) => x !== other.id) });
      await setLinks(sync, other, { spouseIds: other.spouseIds.filter((x) => x !== focus) });
    } else if (kind === 'child') {
      await setLinks(sync, other, other.fatherId === focus ? { fatherId: null } : { motherId: null });
    } else await setLinks(sync, me, { [kind]: null });
  }
  const note = (p: RollEntry) => (p.status === 'deceased' ? ' †' : p.status === 'relative' ? ' ·' : '');
</script>

{#snippet chip(p: RollEntry, remove?: () => void)}
  <span class="chip" class:male={p.gender === 'Male'} class:female={p.gender === 'Female'}>
    <button class="name" onclick={() => (focus = p.id)} title="Show {p.name}'s tree">{p.name}{note(p)}</button>
    {#if canEdit && remove}
      <button class="x" onclick={remove} aria-label="Unlink {p.name}">✕</button>
    {/if}
  </span>
{/snippet}

{#snippet row(label: string, people: RollEntry[], remove?: (p: RollEntry) => () => void, add?: Kind[])}
  {#if people.length || (canEdit && add?.length)}
    <div class="gen" role="group" aria-label={label}>
      <span class="label">{label}</span>
      <div class="chips">
        {#each people as p (p.id)}{@render chip(p, remove?.(p))}{/each}
        {#if canEdit}
          {#each add ?? [] as k (k)}
            <button class="add" onclick={() => start(k)}>+ {LABEL[k]}</button>
          {/each}
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

<Modal title="Family tree" {onclose}>
  {#if me && rel}
    <div class="tree" data-testid="family-tree">
      {@render row('Grandparents', rel.grandparents as RollEntry[])}
      {@render row(
        'Parents',
        rel.parents as RollEntry[],
        (p) => () => unlink(p.id === me.fatherId ? 'fatherId' : 'motherId', p),
        [...(me.fatherId ? [] : (['father'] as Kind[])), ...(me.motherId ? [] : (['mother'] as Kind[]))],
      )}
      <div class="gen centre" role="group" aria-label="{me.name} and spouse">
        <span class="label">{me.name}</span>
        <div class="chips">
          <span class="chip me">
            {#if onopen}
              <button class="name" onclick={() => onopen(me)}>{me.name}{note(me)}</button>
            {:else}<b class="name">{me.name}</b>{/if}
          </span>
          {#each rel.spouses as s (s.id)}{@render chip(s as RollEntry, () => unlink('spouse', s as RollEntry))}{/each}
          {#if canEdit}<button class="add" onclick={() => start('spouse')}>+ {LABEL.spouse}</button>{/if}
        </div>
      </div>
      {@render row('Brothers and sisters', rel.siblings as RollEntry[])}
      {@render row('Children', rel.children as RollEntry[], (p) => () => unlink('child', p), ['child'])}
      {@render row('Grandchildren', rel.grandchildren as RollEntry[])}
      {#if focus !== personId}
        <button class="link" onclick={() => (focus = personId)}>‹ Back to {all.get(personId)?.name}</button>
      {/if}
      <p class="hint">Tap a name to see their tree. † passed away · “·” family only (not a member).</p>
    </div>
  {/if}
</Modal>

{#if adding && me}
  <Modal title="{LABEL[adding]} of {me.name}" onclose={() => (adding = null)}>
    <div class="form">
      <label class="stack">
        Someone already in the app
        <input type="search" bind:value={q} placeholder="Type a name…" autocomplete="off" />
      </label>
      {#if candidates.length}
        <ul class="pick">
          {#each candidates as c (c.id)}
            <li><button class="btn" onclick={() => link(c)}>{c.name}</button></li>
          {/each}
        </ul>
      {/if}
      <fieldset>
        <legend>Or someone new</legend>
        <label class="stack">Full name <input bind:value={newName} maxlength="120" autocomplete="off" /></label>
        <label class="stack">
          Gender
          <select bind:value={newGender}>
            <option value="">—</option>
            <option>Male</option>
            <option>Female</option>
          </select>
        </label>
        <label class="check">
          <input type="checkbox" bind:checked={member} /> A member of the church (on Check-In)
        </label>
        <button class="btn btn-primary" onclick={createAndLink}>Add {newName.trim() || 'them'}</button>
      </fieldset>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </div>
  </Modal>
{/if}

<style>
  .tree {
    display: grid;
    gap: 0.6rem;
  }
  .gen {
    display: grid;
    gap: 0.25rem;
    padding: 0.4rem 0.6rem;
    border-left: 3px solid var(--c-border);
  }
  .gen.centre {
    border-left-color: var(--c-brand);
    background: var(--c-surface);
    border-radius: 0 var(--radius) var(--radius) 0;
  }
  .label {
    font-size: var(--text-sm);
    color: var(--c-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-bg);
  }
  .chip.male {
    border-color: #6b9be0;
  }
  .chip.female {
    border-color: #d98ab5;
  }
  .chip.me {
    border: 2px solid var(--c-brand);
  }
  .name {
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    padding: 0.35rem 0.8rem;
    min-height: 40px;
    cursor: pointer;
  }
  .x {
    border: 0;
    background: none;
    color: var(--c-bad);
    min-width: 36px;
    min-height: 36px;
  }
  .add {
    border: 1px dashed var(--c-border);
    border-radius: 999px;
    background: none;
    color: var(--c-brand);
    padding: 0.35rem 0.8rem;
    min-height: 40px;
  }
  .pick {
    list-style: none;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: var(--tap);
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    justify-self: start;
  }
  .hint {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0;
  }
  .error {
    color: var(--c-bad);
  }
</style>
