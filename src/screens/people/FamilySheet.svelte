<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { PeopleData, RollEntry } from '../../lib/data/people.svelte';
  import { FAMILY_ROLES, FAMILY_ROLE_LABEL, byFamilyRole, type FamilyRole } from '../../../shared/people';
  import Modal from '../../lib/Modal.svelte';
  import { renameFamily, setFamily, setLinks } from './actions';
  import { householdLinks, missingGender } from '../../../shared/tree';
  import FamilyTree from './FamilyTree.svelte';

  let {
    data,
    sync,
    familyId,
    onclose,
  }: { data: PeopleData; sync: SyncEngine; familyId: string; onclose: (msg?: string) => void } = $props();

  const family = $derived(data.families.get(familyId));
  const members = $derived(data.people.filter((p) => p.familyId === familyId).sort(byFamilyRole));
  // svelte-ignore state_referenced_locally
  let name = $state(data.families.get(familyId)?.name ?? '');
  let q = $state('');
  const candidates = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return data.people.filter((p) => p.familyId !== familyId && p.name.toLowerCase().includes(needle)).slice(0, 8);
  });

  async function add(p: RollEntry, role: FamilyRole | null = null) {
    // Clear the search first: the save can take a moment, and the next name may already be typed.
    q = '';
    await setFamily(sync, p, familyId, role ?? (members.length === 0 ? 'head' : null));
  }
  async function setRole(p: RollEntry, role: string) {
    await setFamily(sync, p, familyId, (role || null) as FamilyRole | null);
  }
  async function remove(p: RollEntry) {
    await setFamily(sync, p, null, null);
  }
  let tree = $state<string | null>(null);
  let filled = $state('');
  const proposed = $derived(householdLinks(members));
  const noGender = $derived(missingGender(members));
  async function fillIn() {
    // The proposals shrink as each link is saved: work from a copy.
    const todo = [...proposed];
    const people = [...members];
    for (const c of todo) {
      const p = people.find((m) => m.id === c.id);
      if (p) await setLinks(sync, p, c);
    }
    filled = `Linked: ${todo.length} ${todo.length === 1 ? 'person' : 'people'}. Open a tree to see it.`;
  }
  async function rename() {
    if (name.trim() && name.trim() !== family?.name) await renameFamily(sync, familyId, name);
  }
  // Taking someone out of a family asks once more: a second tap on the same button.
  let sureRemove = $state('');
</script>

<Modal title={family?.name ?? 'Family'} onclose={() => onclose()}>
  <div class="form">
    <label class="stack">
      Family name
      <input bind:value={name} onchange={rename} autocomplete="off" />
    </label>

    <fieldset>
      <legend>Members ({members.length})</legend>
      {#if members.length === 0}
        <p class="hint">No members yet. Add people below.</p>
      {/if}
      <ul class="members">
        {#each members as m (m.id)}
          <li>
            <span class="who">{m.name}</span>
            <label>
              <span class="visually-hidden">Role of {m.name}</span>
              <select value={m.familyRole ?? ''} onchange={(e) => setRole(m, e.currentTarget.value)}>
                <option value="">Role in the family…</option>
                {#each FAMILY_ROLES as r (r)}<option value={r}>{FAMILY_ROLE_LABEL[r]}</option>{/each}
              </select>
            </label>
            <button class="btn" onclick={() => (tree = m.id)} aria-label="Family tree of {m.name}">
              <Icon name="tree" size={18} /> Tree
            </button>
            <button
              class="btn"
              aria-label="Remove {m.name} from this family"
              onclick={() => (sureRemove === m.id ? (remove(m), (sureRemove = '')) : (sureRemove = m.id))}
              onblur={() => (sureRemove = '')}
            >
              {sureRemove === m.id ? 'Sure? Remove' : 'Remove'}
            </button>
          </li>
        {/each}
      </ul>
    </fieldset>

    {#if proposed.length}
      <p class="hint">
        The roles here (head, spouse, children) can fill in the family tree: who is married to whom, and whose children
        they are.
        <button class="btn" onclick={fillIn}>
          <Icon name="tree" size={18} /> Fill in the family tree from these roles
        </button>
      </p>
    {/if}
    {#if noGender.length}
      <p class="hint">
        Set {noGender.map((m) => m.name).join(' and ')}’s gender, so the tree knows who is the father and who the
        mother.
      </p>
    {/if}
    {#if filled}<p role="status">{filled}</p>{/if}

    <fieldset>
      <legend>Add someone</legend>
      <label class="stack">
        <span class="visually-hidden">Search people to add</span>
        <input type="search" bind:value={q} placeholder="Type a name…" autocomplete="off" />
      </label>
      {#if candidates.length}
        <ul class="members">
          {#each candidates as c (c.id)}
            <li>
              <span class="who">
                {c.name}
                {#if c.familyId}<span class="hint">
                    now in {data.families.get(c.familyId)?.name ?? 'another family'}
                  </span>{/if}
              </span>
              <button class="btn" onclick={() => add(c)} aria-label="Add {c.name} to this family">Add</button>
            </li>
          {/each}
        </ul>
      {/if}
    </fieldset>

    <div class="actions">
      <button class="btn btn-primary" onclick={() => onclose()}>Done</button>
    </div>
  </div>
</Modal>

{#if tree}
  <FamilyTree {data} {sync} personId={tree} canEdit onclose={() => (tree = null)} />
{/if}

<style>
  .members {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .members li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .who {
    flex: 1 1 10rem;
    display: flex;
    flex-direction: column;
    font-weight: 600;
  }
</style>
