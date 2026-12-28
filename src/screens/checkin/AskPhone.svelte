<script lang="ts">
  /** The number of someone just checked in who has none on the roll. */
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { Person } from '../../lib/data/checkin.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { needsPhone } from '../../../shared/messages';
  import { setPhone } from '../people/actions';

  let { sync, person, onclose }: { sync: SyncEngine; person: Person; onclose: (msg?: string) => void } = $props();
  let phone = $state('');
  let error = $state('');
  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (needsPhone({ phone })) return void (error = 'That number looks too short. Check it and try again.');
    await setPhone(sync, person, phone.trim());
    onclose(`Number saved for ${person.name}`);
  }
</script>

<Modal title="Phone number for {person.name}" onclose={() => onclose()}>
  <form class="form" onsubmit={save}>
    <label class="stack">
      Phone
      <input
        type="tel"
        inputmode="tel"
        autocomplete="off"
        maxlength="32"
        placeholder="0977 123456"
        bind:value={phone}
      />
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" class="btn" onclick={() => onclose()}>Not now</button>
      <button class="btn btn-primary" disabled={!phone.trim()}>Save number</button>
    </div>
  </form>
</Modal>
