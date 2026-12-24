<script lang="ts">
  import { backTabs } from '../../lib/backTabs.svelte';
  import Loading from '../../lib/Loading.svelte';
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { PeopleData, RollEntry } from '../../lib/data/people.svelte';
  import { FAMILY_ROLE_LABEL, STATUS_LABEL, byFamilyRole, matchesName } from '../../../shared/people';
  import { needsPhone } from '../../../shared/messages';
  import Avatar from '../../lib/Avatar.svelte';
  import PersonSheet from './PersonSheet.svelte';
  import FamilySheet from './FamilySheet.svelte';
  import MergeSheet from './MergeSheet.svelte';
  import AddPersonDialog from '../checkin/AddPersonDialog.svelte';
  import FamilySuggest from './FamilySuggest.svelte';
  import { suggestFamilies } from '../../../shared/families';
  import NamesCheck from './NamesCheck.svelte';
  import { callName } from '../../../shared/duplicates';
  import { findDuplicates, namesToCheck, pairKey, type DupPair } from '../../../shared/duplicates';
  import { createFamily } from './actions';

  let {
    data,
    sync,
    elder,
    merger = elder,
    admin = false,
  }: { data: PeopleData; sync: SyncEngine; elder: boolean; merger?: boolean; admin?: boolean } = $props();

  let view = $state<'people' | 'families'>('people');
  // The phone's Back returns to the tab one was on before.
  backTabs(
    () => view,
    (v) => (view = v),
  );
  let q = $state('');
  let filter = $state<'all' | 'members' | 'visitors' | 'left' | 'nophone'>('all');
  let open = $state<RollEntry | null>(null);
  let openFamily = $state<string | null>(null);
  let newFamily = $state('');
  let toast = $state('');
  let reviewing = $state(false);
  // Those who merge (the ushers and Elders) review likely duplicates, worked out on this phone.
  const duplicates = $derived(merger ? findDuplicates(data.people, data.dismissed) : []);
  // Names to check (a title alone, one name, Bana / Bashi), for the ushers to complete.
  const checks = $derived(namesToCheck(data.people.filter((p) => p.status !== 'deceased')));
  let checking = $state(false);
  let adding = $state(false);
  // Families from surnames and the family tree, for someone to confirm.
  const HIDE = 'hmmi:not-a-family';
  let notFamilies = $state<string[]>(JSON.parse(localStorage.getItem(HIDE) ?? '[]'));
  const suggested = $derived(suggestFamilies(data.people, data.families, new Set(notFamilies)));
  let suggesting = $state(false);
  function hideFamily(key: string) {
    notFamilies = [...notFamilies, key];
    localStorage.setItem(HIDE, JSON.stringify(notFamilies));
  }
  // Opened from the app's search: that person.
  let wanted = sessionStorage.getItem('hmmi:open-person');
  $effect(() => {
    if (!wanted || !data.ready) return;
    open = data.people.find((p) => p.id === wanted) ?? null;
    wanted = null;
    sessionStorage.removeItem('hmmi:open-person');
  });
  // An Elder deciding whether two records from the list are one person.
  let mergePair = $state<DupPair[] | null>(null);

  const shown = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    return data.people.filter((p) => {
      if (needle && !matchesName(p, needle) && !(p.phone ?? '').includes(needle)) return false;
      if (filter === 'members') return p.kind === 'member' && p.status === 'active';
      if (filter === 'visitors') return p.kind === 'visitor';
      if (filter === 'nophone') return p.status === 'active' && needsPhone(p);
      if (filter === 'left') return p.status !== 'active';
      return true;
    });
  });

  const noPhone = $derived(data.people.filter((p) => p.status === 'active' && needsPhone(p)).length);

  const families = $derived(
    [...data.families.values()]
      .map((f) => ({ ...f, members: data.people.filter((p) => p.familyId === f.id).sort(byFamilyRole) }))
      .filter((f) => !q.trim() || f.name.toLowerCase().includes(q.trim().toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  const unassigned = $derived(data.people.filter((p) => !p.familyId).length);

  function sub(p: RollEntry) {
    const parts: string[] = [];
    if (p.kind === 'visitor') parts.push('Visitor');
    const fam = p.familyId ? data.families.get(p.familyId)?.name : null;
    if (fam) parts.push(p.familyRole ? `${fam} · ${FAMILY_ROLE_LABEL[p.familyRole]}` : fam);
    if (p.status !== 'active') parts.push(STATUS_LABEL[p.status]);
    if (p.phone) parts.push(p.phone);
    return parts.join(' · ') || 'No family yet';
  }

  async function addFamily(e: SubmitEvent) {
    e.preventDefault();
    if (!newFamily.trim()) return;
    const id = await createFamily(sync, newFamily);
    newFamily = '';
    openFamily = id;
  }

  function say(msg?: string) {
    if (!msg) return;
    toast = msg;
    setTimeout(() => (toast = ''), 4000);
  }
</script>

<section class="people" aria-labelledby="people-title">
  <h2 id="people-title" class="visually-hidden">People</h2>

  <div class="segs gap" role="tablist" aria-label="People or families">
    <button role="tab" aria-selected={view === 'people'} onclick={() => (view = 'people')}>
      People ({data.people.length})
    </button>
    <button role="tab" aria-selected={view === 'families'} onclick={() => (view = 'families')}>
      Families ({data.families.size})
    </button>
  </div>

  <label class="search">
    <span class="visually-hidden">Search</span>
    <input
      type="search"
      placeholder={view === 'people' ? 'Search name or phone…' : 'Search family…'}
      bind:value={q}
      autocomplete="off"
    />
  </label>

  <button class="btn btn-primary add fab" onclick={() => (adding = true)}>+ Member / Visitor</button>

  {#if merger && duplicates.length}
    <button class="dups" onclick={() => (reviewing = true)}>
      Possible duplicates ({duplicates.length}) — review
    </button>
  {/if}
  {#if data.ready && suggested.length}
    <button class="dups" onclick={() => (suggesting = true)}>Families to suggest ({suggested.length}) — review</button>
  {/if}
  {#if data.ready && checks.length}
    <button class="dups" onclick={() => (checking = true)}>Names to check ({checks.length}) — complete them</button>
  {/if}

  {#if !data.ready}
    <Loading label="Opening People…" />
  {:else if view === 'people'}
    <div class="filters" role="radiogroup" aria-label="Show">
      {#each [['all', 'Everyone'], ['members', 'Active members'], ['visitors', 'Visitors'], ['left', 'Inactive or left'], ['nophone', `No phone number (${noPhone})`]] as [key, label] (key)}
        <label class:on={filter === key}>
          <input type="radio" bind:group={filter} value={key} />
          {label}
        </label>
      {/each}
    </div>
    <ul class="list">
      {#each shown as p (p.id)}
        <li>
          <button class="row" onclick={() => (open = p)} data-testid="person-row">
            <Avatar name={p.name} />
            <span class="txt">
              <span class="name">
                {p.name}{#if p.knownAs && p.knownAs !== p.name}<span class="known"> · {p.knownAs}</span>{/if}
              </span>
              <span class="sub">{sub(p)}</span>
            </span>
          </button>
        </li>
      {:else}
        <li class="empty">Nobody matches.</li>
      {/each}
    </ul>
  {:else}
    <form class="new" onsubmit={addFamily}>
      <label class="grow">
        <span class="visually-hidden">New family name</span>
        <input bind:value={newFamily} placeholder="New family, e.g. Mwale family" autocomplete="off" />
      </label>
      <button class="btn btn-primary" disabled={!newFamily.trim()}>Create</button>
    </form>
    <p class="muted small">{unassigned} {unassigned === 1 ? 'person has' : 'people have'} no family yet.</p>
    <ul class="list">
      {#each families as f (f.id)}
        <li>
          <button class="row" onclick={() => (openFamily = f.id)} data-testid="family-row">
            <span class="name">{f.name}</span>
            <span class="sub">
              {f.members.length ? f.members.map((m) => callName(m.name, m.knownAs)).join(', ') : 'No members yet'}
            </span>
          </button>
        </li>
      {:else}
        <li class="empty">No families yet. Create the first one above.</li>
      {/each}
    </ul>
  {/if}
</section>

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

{#if open}
  <PersonSheet
    {data}
    {sync}
    {elder}
    {admin}
    person={open}
    onclose={(msg) => {
      open = null;
      say(msg);
    }}
  />
{/if}

{#if adding}
  <AddPersonDialog
    {sync}
    people={data.people}
    onexisting={(id) => {
      adding = false;
      open = data.people.find((p) => p.id === id) ?? null;
    }}
    onclose={(msg) => {
      adding = false;
      say(msg);
    }}
  />
{/if}

{#if suggesting}
  <FamilySuggest
    {data}
    {sync}
    list={suggested}
    onhide={hideFamily}
    onopen={(id) => {
      suggesting = false;
      openFamily = id;
    }}
    onclose={() => (suggesting = false)}
  />
{/if}

{#if checking}
  <NamesCheck
    {checks}
    elder={merger}
    onopen={(p) => {
      checking = false;
      open = p;
    }}
    onmerge={(a, b) => {
      checking = false;
      // The fuller record (the one on the roll already) is offered as the one to keep.
      mergePair = [{ a: b, b: a, reason: 'similar-name', key: pairKey(a.id, b.id) }];
    }}
    onclose={() => (checking = false)}
  />
{/if}

{#if mergePair}
  <MergeSheet
    {data}
    {sync}
    copyAttendance={elder}
    pairs={mergePair}
    onclose={(msg) => {
      mergePair = null;
      say(msg);
    }}
  />
{/if}

{#if reviewing}
  <MergeSheet
    {data}
    {sync}
    copyAttendance={elder}
    pairs={duplicates}
    onclose={(msg) => {
      reviewing = false;
      say(msg);
    }}
  />
{/if}

{#if openFamily}
  <FamilySheet
    {data}
    {sync}
    familyId={openFamily}
    onclose={(msg) => {
      openFamily = null;
      say(msg);
    }}
  />
{/if}

<style>
  .known {
    font-weight: 500;
    color: var(--c-muted);
  }
  .people {
    max-width: var(--measure-wide);
    margin: 0 auto 5rem;
  }
  .search input,
  .new input {
    width: 100%;
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .add {
    margin-top: 0.75rem;
  }
  .dups {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    margin: 0.5rem 0 0;
    padding: 0 0.9rem;
    border: 0;
    border-radius: var(--radius);
    background: var(--c-accent);
    font-weight: 600;
    color: var(--c-text);
    text-align: left;
  }
  .dups::after {
    content: '›';
    color: var(--c-brand);
    font-size: 1.3rem;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin: 0.75rem 0;
  }
  .filters label {
    display: inline-flex;
    align-items: center;
    min-height: 40px;
    padding: 0 0.8rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .filters label.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    font-weight: 600;
  }
  .filters input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .filters label:has(input:focus-visible) {
    outline: 3px solid var(--c-focus);
  }
  .new {
    display: flex;
    gap: 0.5rem;
    max-width: 32rem;
    margin-top: 0.75rem;
  }
  .grow {
    flex: 1;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .list li + li {
    border-top: 1px solid var(--c-border);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-height: 60px;
    padding: 0.5rem 0.75rem;
    border: 0;
    background: none;
    text-align: left;
  }
  .txt {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .name {
    font-weight: 600;
  }
  .sub {
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .empty {
    padding: 1rem;
    color: var(--c-muted);
  }
  .muted {
    color: var(--c-muted);
  }
  .small {
    font-size: var(--text-sm);
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 20;
    max-width: calc(100% - 1.5rem);
    padding: 0.75rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
  /* Wide screens: people in columns. */
  /* Two columns when the list has about 720 px, three from about 1180 (beside the menu). */
  @media (min-width: 820px) {
    .list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: 1.5rem;
      padding: 0 0.25rem;
    }
    .list li:nth-child(2) {
      border-top: 0;
    }
  }
  @media (min-width: 1400px) {
    .list {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .list li:nth-child(3) {
      border-top: 0;
    }
  }
</style>
