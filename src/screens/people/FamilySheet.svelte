<script lang="ts">
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { PeopleData, RollEntry } from '../../lib/data/people.svelte';
  import { FAMILY_ROLES, FAMILY_ROLE_LABEL, byFamilyRole, type FamilyRole } from '../../../shared/people';
  import Modal from '../../lib/Modal.svelte';
  import { renameFamily, setFamily } from './actions';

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
  async function rename() {
    if (name.trim() && name.trim() !== family?.name) await renameFamily(sync, familyId, name);
  }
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
                <option value="">Role not given</option>
                {#each FAMILY_ROLES as r (r)}<option value={r}>{FAMILY_ROLE_LABEL[r]}</option>{/each}
              </select>
            </label>
            <button class="btn" onclick={() => remove(m)} aria-label="Remove {m.name} from this family">Remove</button>
          </li>
        {/each}
      </ul>
    </fieldset>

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
