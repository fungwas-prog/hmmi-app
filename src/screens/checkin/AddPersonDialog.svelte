<script lang="ts">
  import type { SyncEngine } from '../../lib/sync/engine';
  import { addPerson, type NewPerson, type Service } from './actions';
  import Modal from './Modal.svelte';

  let {
    sync,
    svc,
    canCheckIn,
    onclose,
  }: { sync: SyncEngine; svc: Service; canCheckIn: boolean; onclose: (msg?: string) => void } = $props();

  let p = $state<NewPerson>({ kind: 'visitor', first: '', last: '', gender: null, phone: '' });
  // svelte-ignore state_referenced_locally
  let checkInNow = $state(canCheckIn);
  let error = $state('');
  let busy = $state(false);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!p.first.trim()) return void (error = 'Enter the first name');
    if (p.kind === 'member' && !p.last.trim()) return void (error = 'Enter the last name');
    busy = true;
    const { name } = await addPerson(sync, p, canCheckIn && checkInNow ? svc : null);
    const msg = p.kind === 'visitor' ? `Welcome, ${name}!` : `${name} added as a member.`;
    onclose(msg + (canCheckIn && checkInNow ? ' Checked in.' : ''));
  }
</script>

<Modal title="Add a member or visitor" onclose={() => onclose()}>
  <form onsubmit={save}>
    <div class="kinds" role="radiogroup" aria-label="Kind">
      <label class:on={p.kind === 'visitor'}><input type="radio" bind:group={p.kind} value="visitor" /> Visitor</label>
      <label class:on={p.kind === 'member'}><input type="radio" bind:group={p.kind} value="member" /> New member</label>
    </div>
    <div class="grid">
      <label>First name <input bind:value={p.first} autocomplete="off" autocapitalize="words" required /></label>
      <label>
        Last name{p.kind === 'visitor' ? ' (optional)' : ''}
        <input bind:value={p.last} autocomplete="off" autocapitalize="words" />
      </label>
      <label>
        Gender
        <select bind:value={p.gender}>
          <option value={null}>Not given</option>
          <option value="Male">Male</option>
          <option value="Female">Female</option>
        </select>
      </label>
      <label>Phone (optional) <input bind:value={p.phone} type="tel" inputmode="tel" autocomplete="off" /></label>
    </div>
    {#if canCheckIn}
      <label class="check">
        <input type="checkbox" bind:checked={checkInNow} /> Check them in to today's {svc.meeting.name}
      </label>
    {/if}
    <p class="hint">An Elder can add their email, address and other details later.</p>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" class="btn" onclick={() => onclose()}>Cancel</button>
      <button class="btn btn-primary" disabled={busy}>Save</button>
    </div>
  </form>
</Modal>

<style>
  .kinds {
    display: flex;
    gap: 0.5rem;
    margin-bottom: 1rem;
  }
  .kinds label {
    display: inline-flex;
    align-items: center;
    min-height: var(--tap);
    padding: 0 1rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    cursor: pointer;
  }
  .kinds label.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    font-weight: 600;
  }
  .kinds input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .kinds label:has(input:focus-visible) {
    outline: 3px solid var(--c-focus);
  }
  .grid {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  }
  .grid label {
    display: grid;
    gap: 0.25rem;
  }
  input:not([type='radio'], [type='checkbox']),
  select {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--tap);
    margin-top: 0.75rem;
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  .hint {
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .error {
    color: var(--c-bad);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
  }
</style>
