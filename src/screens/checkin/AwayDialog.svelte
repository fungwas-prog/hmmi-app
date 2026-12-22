<script lang="ts">
  import { here } from '../../lib/device';
  import Icon from '../../lib/Icon.svelte';
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { Mark, Person } from '../../lib/data/checkin.svelte';
  import { AWAY_ICONS, AWAY_REASONS, type AwayReason } from '../../../shared/attendance';
  import { clearAway, markAway, type Service } from './actions';
  import Modal from '../../lib/Modal.svelte';

  let {
    sync,
    svc,
    person,
    mark,
    onclose,
  }: { sync: SyncEngine; svc: Service; person: Person; mark: Mark | null; onclose: (msg?: string) => void } = $props();

  // svelte-ignore state_referenced_locally
  let reason = $state<AwayReason | null>(mark?.state === 'away' ? mark.reason : null);
  // svelte-ignore state_referenced_locally
  let note = $state(mark?.state === 'away' ? (mark.note ?? '') : '');
  let error = $state('');
  const saved = () => (navigator.onLine ? '' : ` — saved on ${here}`);

  async function save() {
    if (!reason) {
      error = 'Choose a reason';
      return;
    }
    await markAway(sync, svc, person.id, person.name, reason, note);
    onclose(`${person.name} marked ${reason.toLowerCase()}${saved()}`);
  }

  async function clear() {
    await clearAway(sync, svc, person.id, person.name);
    onclose(`Away reason cleared${saved()}`);
  }
</script>

<Modal title="{person.name} is away" onclose={() => onclose()}>
  <fieldset>
    <legend>Reason</legend>
    <div class="reasons">
      {#each AWAY_REASONS as r (r)}
        <label class="reason" class:on={reason === r}>
          <input type="radio" name="reason" value={r} bind:group={reason} />
          <Icon name={AWAY_ICONS[r]} size={20} />
          {r}
        </label>
      {/each}
    </div>
  </fieldset>
  <label class="field">
    Note (optional)
    <input bind:value={note} maxlength="200" placeholder="e.g. in hospital, travelled to Lusaka" autocomplete="off" />
  </label>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="actions">
    {#if mark?.state === 'away'}<button class="btn" onclick={clear}>Clear</button>{/if}
    <span class="grow"></span>
    <button class="btn" onclick={() => onclose()}>Cancel</button>
    <button class="btn btn-primary" disabled={!reason} onclick={save}>Save</button>
  </div>
</Modal>

<style>
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
  }
  legend {
    font-weight: 600;
    margin-bottom: 0.5rem;
  }
  /* Even columns: three and two on a phone, not two, two and one. */
  .reasons {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(5.5rem, 1fr));
    gap: 0.5rem;
  }
  .reason {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    min-height: var(--tap);
    padding: 0 0.9rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    cursor: pointer;
  }
  .reason.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    font-weight: 600;
  }
  .reason input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .reason:has(input:focus-visible) {
    outline: 3px solid var(--c-focus);
  }
  .field {
    display: grid;
    gap: 0.25rem;
    margin-top: 1rem;
  }
  .field input {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .error {
    color: var(--c-bad);
    margin: 0.5rem 0 0;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    margin-top: 1.25rem;
  }
  .grow {
    flex: 1;
  }
</style>
