<script lang="ts">
  import { callName } from '../../../shared/duplicates';
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { Person } from '../../lib/data/checkin.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { checkIn, type Service } from './actions';

  let {
    sync,
    svc,
    person,
    others,
    onclose,
  }: { sync: SyncEngine; svc: Service; person: Person; others: Person[]; onclose: (msg?: string) => void } = $props();

  // Everyone ticked: untick whoever is not here.
  // svelte-ignore state_referenced_locally
  let chosen = $state<string[]>(others.map((o) => o.id));
  let busy = $state(false);

  async function save() {
    busy = true;
    const picked = others.filter((o) => chosen.includes(o.id));
    for (const o of picked) await checkIn(sync, svc, o.id, o.name);
    onclose(
      picked.length
        ? `✓ ${picked.length} more of ${callName(person.name, person.knownAs)}'s family checked in`
        : undefined,
    );
  }
</script>

<Modal title="Check in {callName(person.name, person.knownAs)}'s family" onclose={() => onclose()}>
  <div class="form">
    <p class="hint">Untick anyone who is not here today.</p>
    <fieldset>
      <legend class="visually-hidden">Family members</legend>
      {#each others as o (o.id)}
        <label class="check"><input type="checkbox" bind:group={chosen} value={o.id} /> {o.name}</label>
      {/each}
    </fieldset>
    <div class="actions">
      <button class="btn" onclick={() => onclose()}>Cancel</button>
      <button class="btn btn-primary" onclick={save} disabled={busy || chosen.length === 0}>
        Check in {chosen.length}
      </button>
    </div>
  </div>
</Modal>
