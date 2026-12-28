<script lang="ts">
  import Loading from '../../lib/Loading.svelte';
  import Icon from '../../lib/Icon.svelte';
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { HistoryEntry, PeopleData, RollEntry } from '../../lib/data/people.svelte';
  import { emptyDetails, type PersonDetails } from '../checkin/actions';
  import { FAMILY_ROLES, FAMILY_ROLE_LABEL, STATUSES, STATUS_LABEL } from '../../../shared/people';
  import Modal from '../../lib/Modal.svelte';
  import Avatar from '../../lib/Avatar.svelte';
  import { whatsApp } from '../../../shared/messages';
  import DetailsFields from '../../lib/forms/DetailsFields.svelte';
  import KnownAsField from '../../lib/forms/KnownAsField.svelte';
  import { savePerson } from './actions';
  import AccessSection from './AccessSection.svelte';
  import PersonAbout from './PersonAbout.svelte';
  import FamilyTree from './FamilyTree.svelte';

  let {
    data,
    sync,
    elder,
    admin = false,
    person,
    onclose,
  }: {
    data: PeopleData;
    sync: SyncEngine;
    elder: boolean;
    admin?: boolean;
    person: RollEntry;
    onclose: (msg?: string) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const rollBefore = { ...person };
  // svelte-ignore state_referenced_locally
  let roll = $state({ ...person });
  let details = $state<PersonDetails>(emptyDetails());
  let detailsBefore: PersonDetails = emptyDetails();
  let loaded = $state(false);
  let error = $state('');
  let busy = $state(false);
  let history = $state<HistoryEntry[] | null>(null);
  let historyError = $state(false);
  let tree = $state(false);

  // svelte-ignore state_referenced_locally
  void data.details(person.id).then((d) => {
    details = d;
    detailsBefore = structuredClone(d);
    loaded = true;
  });

  const families = $derived([...data.families.values()].sort((a, b) => a.name.localeCompare(b.name)));

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!roll.name.trim()) return void (error = 'Enter the name');
    if (details.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim()))
      return void (error = 'Check the email address, or leave it empty');
    busy = true;
    const n = await savePerson(
      sync,
      person.id,
      { roll: rollBefore, details: detailsBefore },
      { roll: { ...roll, familyRole: roll.familyId ? roll.familyRole : null }, details },
    );
    onclose(n ? `Saved ${n} change${n === 1 ? '' : 's'} for ${roll.name.trim()}` : 'Nothing changed');
  }

  async function showHistory() {
    try {
      history = await data.history(person.id);
    } catch {
      historyError = true;
    }
  }
  const FIELD_LABEL: Record<string, string> = {
    name: 'Name',
    kind: 'Member or visitor',
    status: 'Status',
    familyId: 'Family',
    familyRole: 'Role in family',
    phone: 'Phone',
    gender: 'Gender',
    middleName: 'Middle name',
    email: 'Email',
    address: 'Address',
    birthDate: 'Date of birth',
    occupation: 'Occupation',
    employer: 'Employer',
    qualifications: 'Qualifications',
    comingFrom: 'Coming from',
    homeChurch: 'Home church',
    staying: 'Staying',
    baptized: 'Baptized',
    wantsBaptism: 'Wants baptism',
    portrait: 'Portrait',
  };
  const show = (field: string, v: unknown) =>
    v === null || v === undefined || v === ''
      ? '—'
      : field === 'familyId'
        ? (data.families.get(String(v))?.name ?? String(v))
        : String(v);
  const when = (ms: number) =>
    new Date(ms).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  const wa = $derived(whatsApp(person.phone, ''));
</script>

<Modal title={person.name} onclose={() => onclose()}>
  <form class="form" onsubmit={save}>
    <!-- Who this is, and the two things most wanted: to call and to message. -->
    <div class="who" data-testid="person-head">
      {#if details.portrait}
        <img class="portrait" src={details.portrait} alt="Portrait of {person.name}" />
      {:else}
        <Avatar name={person.name} size={64} />
      {/if}
      <div class="who-text">
        <b>{person.knownAs || person.name}</b>
        <span class="muted">
          {[
            person.kind === 'visitor' ? 'Visitor' : 'Member',
            person.kind === 'member' && STATUS_LABEL[person.status],
            person.phone,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      {#if wa}
        <div class="who-acts">
          <a class="btn small" href="tel:{person.phone}"><Icon name="call" size={16} /> Call</a>
          <a class="btn small" href={wa} target="_blank" rel="noopener">WhatsApp</a>
        </div>
      {/if}
    </div>
    <PersonAbout personId={person.id} {elder} />
    <div class="chips" role="radiogroup" aria-label="Member or visitor">
      <label class:on={roll.kind === 'member'}>
        <input type="radio" bind:group={roll.kind} value="member" /> Member
      </label>
      <label class:on={roll.kind === 'visitor'}>
        <input type="radio" bind:group={roll.kind} value="visitor" /> Visitor
      </label>
    </div>
    <div class="grid">
      <label>Full name <input bind:value={roll.name} autocomplete="off" autocapitalize="words" required /></label>
      <label>Phone <input bind:value={roll.phone} type="tel" inputmode="tel" autocomplete="off" /></label>
      <label>
        Gender
        <select bind:value={roll.gender}>
          <option value={null}>Not given</option>
          <option value="Male">Male</option>
          <option value="Female">Female</option>
        </select>
      </label>
      <label>
        Status
        <select bind:value={roll.status}>
          {#each STATUSES as s (s)}<option value={s}>{STATUS_LABEL[s]}</option>{/each}
        </select>
      </label>
    </div>
    <KnownAsField bind:value={roll.knownAs} />

    <fieldset>
      <legend>Family</legend>
      <div class="grid">
        <label>
          Which family
          <select bind:value={roll.familyId}>
            <option value={null}>No family</option>
            {#each families as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
          </select>
        </label>
        {#if roll.familyId}
          <label>
            Role in family
            <select bind:value={roll.familyRole}>
              <option value={null}>Not given</option>
              {#each FAMILY_ROLES as r (r)}<option value={r}>{FAMILY_ROLE_LABEL[r]}</option>{/each}
            </select>
          </label>
        {/if}
      </div>
      <p class="hint">To start a new family, use Families on the People screen.</p>
    </fieldset>

    {#if loaded}
      <details class="more" open>
        <summary>Personal details</summary>
        <p class="hint">Ushers, Elders and the person can see these; the Treasury cannot.</p>
        <DetailsFields bind:details />
      </details>
    {:else}
      <Loading label="Opening the details…" />
    {/if}

    {#if elder && loaded}
      <AccessSection
        personId={person.id}
        familyId={roll.familyId}
        email={details.email}
        name={roll.name}
        phone={roll.phone}
        {admin}
      />
    {/if}

    <button type="button" class="btn" onclick={() => (tree = true)}><Icon name="tree" size={18} /> Family tree</button>

    {#if elder}
      <details class="more" ontoggle={(e) => (e.currentTarget as HTMLDetailsElement).open && !history && showHistory()}>
        <summary>History</summary>
        {#if historyError}
          <p class="hint">History could not be loaded. It needs a connection; try again when online.</p>
        {:else if history === null}
          <p class="hint">Opening…</p>
        {:else if history.length === 0}
          <p class="hint">No changes recorded yet.</p>
        {:else}
          <ul class="history">
            {#each history as h, i (i)}
              <li>
                <strong>{FIELD_LABEL[h.field] ?? h.field}</strong>: {show(h.field, h.from)} → {show(h.field, h.to)}
                <span class="hint">{when(h.at)}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </details>
    {/if}

    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" class="btn" onclick={() => onclose()}>Cancel</button>
      <button class="btn btn-primary" disabled={busy || !loaded}>Save person</button>
    </div>
  </form>
</Modal>

{#if tree}
  <FamilyTree {data} {sync} personId={person.id} canEdit onclose={() => (tree = false)} />
{/if}

<style>
  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 0.8rem;
    padding-bottom: 0.6rem;
    border-bottom: 1px solid var(--c-border);
  }
  .who-text {
    flex: 1 1 9rem;
    display: grid;
    min-width: 0;
  }
  .who-text b {
    font-size: var(--text-lg);
  }
  .who-acts {
    display: flex;
    gap: 0.4rem;
  }
  .who-acts a {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: inherit;
    text-decoration: none;
  }
  .portrait {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    object-fit: cover;
  }
  .history {
    list-style: none;
    padding: 0;
    margin: 0.5rem 0 0;
    display: grid;
    gap: 0.5rem;
  }
  .history li {
    display: grid;
  }
</style>
