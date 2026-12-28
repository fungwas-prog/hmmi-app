<script lang="ts">
  import type { SyncEngine } from '../../lib/sync/engine';
  import {
    addPerson,
    emptyDetails,
    emptyRequests,
    type NewPerson,
    type PersonDetails,
    type PersonRequests,
    type Service,
  } from './actions';
  import { alreadyOnRoll } from '../../../shared/duplicates';
  import Modal from '../../lib/Modal.svelte';
  import DetailsFields from '../../lib/forms/DetailsFields.svelte';
  import KnownAsField from '../../lib/forms/KnownAsField.svelte';

  let {
    sync,
    svc = null,
    canCheckIn = false,
    people = [],
    onexisting,
    existingLabel = 'Open',
    onclose,
  }: {
    sync: SyncEngine;
    svc?: Service | null;
    canCheckIn?: boolean;
    /** The roll, to warn before someone is added twice. */
    people?: readonly { id: string; name: string; phone: string | null; knownAs?: string | null }[];
    /** It is someone already on the roll: use that record. */
    onexisting?: (id: string) => void;
    existingLabel?: string;
    onclose: (msg?: string) => void;
  } = $props();

  let p = $state<NewPerson>({ kind: 'visitor', first: '', last: '', gender: null, phone: '', knownAs: '' });
  let details = $state<PersonDetails>(emptyDetails());
  let requests = $state<PersonRequests>(emptyRequests());
  // svelte-ignore state_referenced_locally
  let checkInNow = $state(canCheckIn);
  let error = $state('');
  let busy = $state(false);

  // Perhaps on the roll already: shown as the name is typed; an exact match is asked about once.
  const matches = $derived(alreadyOnRoll(people, `${p.first} ${p.last}`, p.phone));
  let another = $state('');

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (!p.first.trim() && !p.knownAs?.trim())
      return void (error = 'Enter the first name, or how they are known (e.g. Bana Ruth)');
    if (p.kind === 'member' && p.first.trim() && !p.last.trim()) return void (error = 'Enter the last name');
    if (details.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim()))
      return void (error = 'Check the email address, or leave it empty');
    const same = matches.find((m) => m.sure)?.person;
    if (same && another !== same.id) {
      another = same.id;
      return void (error = `${same.name} is on the roll already. If this is someone else, tap Save again.`);
    }
    busy = true;
    const chk = canCheckIn && checkInNow;
    const { name, requests: passed } = await addPerson(sync, p, chk ? svc : null, details, requests);
    const msg = p.kind === 'visitor' ? `Welcome, ${name}!` : `${name} added as a member.`;
    onclose(msg + (chk ? ' Checked in.' : '') + (passed ? ' Requests passed on.' : ''));
  }
</script>

<Modal title="Add a member or visitor" onclose={() => onclose()}>
  <form class="form" onsubmit={save}>
    <div class="chips" role="radiogroup" aria-label="Kind">
      <label class:on={p.kind === 'visitor'}><input type="radio" bind:group={p.kind} value="visitor" /> Visitor</label>
      <label class:on={p.kind === 'member'}><input type="radio" bind:group={p.kind} value="member" /> New member</label>
    </div>
    <div class="grid">
      <label>First name <input bind:value={p.first} autocomplete="off" autocapitalize="words" /></label>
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
    {#if matches.length}
      <div class="already" role="status" data-testid="already">
        <b>On the roll already?</b>
        {#each matches as m (m.person.id)}
          <div class="match">
            <span>
              {m.person.name}{m.person.knownAs ? ` · ${m.person.knownAs}` : ''}{m.person.phone
                ? ` · ${m.person.phone}`
                : ''}
            </span>
            {#if onexisting}
              <button type="button" class="btn small" onclick={() => onexisting!(m.person.id)}>
                {existingLabel}<span class="visually-hidden"> {m.person.name}</span>
              </button>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
    <KnownAsField bind:value={p.knownAs!} />
    <p class="hint">
      Bana, Bashi, Br, Sr and Mrs are forms of respect: put them under “Known as”, and their own name above if you know
      it.
    </p>

    <details class="more">
      <summary>More details</summary>
      <p class="hint">All optional. Ushers, Elders and the person can see these details; the Treasury cannot.</p>

      <DetailsFields bind:details />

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

    {#if canCheckIn && svc}
      <label class="check">
        <input type="checkbox" bind:checked={checkInNow} /> Check them in to today's {svc.meeting.name}
      </label>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" class="btn" onclick={() => onclose()}>Cancel</button>
      <button class="btn btn-primary" disabled={busy}>Save person</button>
    </div>
  </form>
</Modal>

<style>
  .already {
    display: grid;
    gap: 0.4rem;
    margin: 0.75rem 0;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--c-wait);
    border-radius: var(--radius);
  }
  .match {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
</style>
