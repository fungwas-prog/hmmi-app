<script lang="ts">
  import type { SyncEngine } from '../../lib/sync/engine';
  import {
    addPerson,
    emptyDetails,
    emptyRequests,
    resizePortrait,
    type NewPerson,
    type PersonDetails,
    type PersonRequests,
    type Service,
  } from './actions';
  import Modal from './Modal.svelte';

  let {
    sync,
    svc,
    canCheckIn,
    onclose,
  }: { sync: SyncEngine; svc: Service; canCheckIn: boolean; onclose: (msg?: string) => void } = $props();

  let p = $state<NewPerson>({ kind: 'visitor', first: '', last: '', gender: null, phone: '' });
  let details = $state<PersonDetails>(emptyDetails());
  let requests = $state<PersonRequests>(emptyRequests());
  // svelte-ignore state_referenced_locally
  let checkInNow = $state(canCheckIn);
  let error = $state('');
  let photoError = $state('');
  let busy = $state(false);
  const today = new Date().toISOString().slice(0, 10);

  async function pickPhoto(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    photoError = '';
    if (!file) return;
    try {
      details.portrait = await resizePortrait(file);
    } catch (err) {
      photoError = (err as Error).message || 'This photo could not be used. Try another one.';
    }
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!p.first.trim()) return void (error = 'Enter the first name');
    if (p.kind === 'member' && !p.last.trim()) return void (error = 'Enter the last name');
    if (details.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim()))
      return void (error = 'Check the email address, or leave it empty');
    busy = true;
    const chk = canCheckIn && checkInNow;
    const { name, requests: passed } = await addPerson(sync, p, chk ? svc : null, details, requests);
    const msg = p.kind === 'visitor' ? `Welcome, ${name}!` : `${name} added as a member.`;
    onclose(msg + (chk ? ' Checked in.' : '') + (passed ? ' Requests passed on.' : ''));
  }
</script>

<Modal title="Add a member or visitor" onclose={() => onclose()}>
  <form onsubmit={save}>
    <div class="chips" role="radiogroup" aria-label="Kind">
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
      <label>Phone <input bind:value={p.phone} type="tel" inputmode="tel" autocomplete="off" /></label>
    </div>

    <details class="more">
      <summary>More details</summary>
      <p class="hint">All optional. Only Elders and the person can see these details later.</p>

      <fieldset>
        <legend>Contact</legend>
        <div class="grid">
          <label>
            Email
            <input bind:value={details.email} type="email" inputmode="email" autocomplete="off" autocapitalize="none" />
          </label>
          <label>Address or area <input bind:value={details.address} autocomplete="off" /></label>
        </div>
      </fieldset>

      <fieldset>
        <legend>About them</legend>
        <div class="grid">
          <label>Middle name <input bind:value={details.middleName} autocomplete="off" autocapitalize="words" /></label>
          <label>Date of birth <input bind:value={details.birthDate} type="date" max={today} /></label>
          <label>Occupation or school <input bind:value={details.occupation} autocomplete="off" /></label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Where they are coming from</legend>
        <div class="grid">
          <label>Town or area <input bind:value={details.comingFrom} autocomplete="off" /></label>
          <label>Home church <input bind:value={details.homeChurch} autocomplete="off" /></label>
        </div>
        <p class="q" id="staying-q">Are they staying?</p>
        <div class="chips" role="radiogroup" aria-labelledby="staying-q">
          <label class:on={details.staying === 'visiting'}>
            <input type="radio" bind:group={details.staying} value="visiting" /> Just visiting
          </label>
          <label class:on={details.staying === 'staying'}>
            <input type="radio" bind:group={details.staying} value="staying" /> Come to stay
          </label>
          <label class:on={details.staying === 'unsure'}>
            <input type="radio" bind:group={details.staying} value="unsure" /> Not sure yet
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Baptized?</legend>
        <div class="chips" role="radiogroup" aria-label="Baptized?">
          <label class:on={details.baptized === 'yes'}>
            <input type="radio" bind:group={details.baptized} value="yes" /> Yes
          </label>
          <label class:on={details.baptized === 'no'}>
            <input type="radio" bind:group={details.baptized} value="no" /> No
          </label>
          <label class:on={details.baptized === 'unsure'}>
            <input type="radio" bind:group={details.baptized} value="unsure" /> Not sure
          </label>
        </div>
        {#if details.baptized === 'no' || details.baptized === 'unsure'}
          <label class="check">
            <input type="checkbox" bind:checked={details.wantsBaptism} /> Would like to be baptized
          </label>
        {/if}
      </fieldset>

      <fieldset>
        <legend>Portrait</legend>
        <div class="photo">
          {#if details.portrait}
            <img src={details.portrait} alt="Portrait preview" />
          {/if}
          <label class="btn">
            {details.portrait ? 'Change photo' : 'Take or choose a photo'}
            <input class="visually-hidden" type="file" accept="image/*" capture="user" onchange={pickPhoto} />
          </label>
          {#if details.portrait}
            <button type="button" class="btn" onclick={() => (details.portrait = '')}>Remove</button>
          {/if}
        </div>
        {#if photoError}<p class="error" role="alert">{photoError}</p>{/if}
      </fieldset>

      <fieldset>
        <legend>Requests for the care team</legend>
        <label class="stack">
          Prayer request
          <textarea bind:value={requests.prayer} rows="2" maxlength="2000"></textarea>
        </label>
        {#if requests.prayer.trim()}
          <label class="check">
            <input type="checkbox" bind:checked={requests.prayerConfidential} /> Confidential (Elders only)
          </label>
        {/if}
        <label class="stack">
          Needs help with
          <textarea bind:value={requests.help} rows="2" maxlength="2000"></textarea>
        </label>
        <label class="check"><input type="checkbox" bind:checked={requests.visit} /> Would like a visit</label>
        {#if requests.visit}
          <label class="stack">
            Note for the visit (optional)
            <input bind:value={requests.visitNote} maxlength="500" autocomplete="off" />
          </label>
        {/if}
      </fieldset>
    </details>

    {#if canCheckIn}
      <label class="check">
        <input type="checkbox" bind:checked={checkInNow} /> Check them in to today's {svc.meeting.name}
      </label>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" class="btn" onclick={() => onclose()}>Cancel</button>
      <button class="btn btn-primary" disabled={busy}>Save</button>
    </div>
  </form>
</Modal>

<style>
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0.5rem 0 0.75rem;
  }
  .chips label {
    display: inline-flex;
    align-items: center;
    min-height: var(--tap);
    padding: 0 1rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    cursor: pointer;
  }
  .chips label.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    font-weight: 600;
  }
  .chips input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .chips label:has(input:focus-visible) {
    outline: 3px solid var(--c-focus);
  }
  .grid {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  }
  .grid label,
  .stack {
    display: grid;
    gap: 0.25rem;
  }
  .stack {
    margin-top: 0.5rem;
  }
  input:not([type='radio'], [type='checkbox'], [type='file']),
  select,
  textarea {
    min-height: var(--tap);
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  textarea {
    resize: vertical;
  }
  .more {
    margin-top: 1rem;
    border-top: 1px solid var(--c-border);
    padding-top: 0.5rem;
  }
  .more summary {
    min-height: var(--tap);
    display: flex;
    align-items: center;
    font-weight: 600;
    color: var(--c-brand);
    cursor: pointer;
  }
  fieldset {
    border: 0;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  legend {
    font-weight: 600;
    margin-bottom: 0.25rem;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--tap);
    margin-top: 0.5rem;
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  .photo {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
  .photo img {
    width: 72px;
    height: 72px;
    object-fit: cover;
    border-radius: 50%;
  }
  .q {
    margin: 0.75rem 0 0;
  }
  .hint {
    margin: 0;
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
