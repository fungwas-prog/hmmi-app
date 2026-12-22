<script lang="ts">
  /** Phone numbers still missing from the roll, for an usher to ask for and fill in at the door. */
  import { untrack } from 'svelte';
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { CheckInData, Person } from '../../lib/data/checkin.svelte';
  import { needsPhone } from '../../../shared/messages';
  import { matchesName } from '../../../shared/people';
  import Modal from '../../lib/Modal.svelte';
  import { setPhone } from '../people/actions';

  let { data, sync, onclose }: { data: CheckInData; sync: SyncEngine; onclose: () => void } = $props();

  // Kept as it was when opened, so a name does not jump away while the next is typed.
  const here = (p: Person) => data.marks.get(p.id)?.state === 'present';
  const asked = untrack(() => data.people.filter(needsPhone).sort((a, b) => Number(here(b)) - Number(here(a))));
  let typed = $state<Record<string, string>>({});
  let saved = $state<Record<string, string>>({});
  let wrong = $state('');
  let q = $state('');
  const shown = $derived(q.trim() ? asked.filter((p) => matchesName(p, q.trim().toLowerCase())) : asked);
  const left = $derived(asked.filter((p) => !saved[p.id]).length);

  async function save(e: SubmitEvent, p: Person) {
    e.preventDefault();
    const phone = (typed[p.id] ?? '').trim();
    if (needsPhone({ phone })) return void (wrong = p.id);
    wrong = '';
    await setPhone(sync, p, phone);
    saved[p.id] = phone;
  }
</script>

<Modal title="Phone numbers missing ({left})" {onclose}>
  <p class="muted">
    Ask, type the number and tap Save. Those checked in now come first. Children are left out: they are reached through
    their parents.
  </p>
  <input
    type="search"
    class="q"
    placeholder="Search name…"
    aria-label="Search name"
    bind:value={q}
    autocomplete="off"
  />
  <ul>
    {#each shown as p (p.id)}
      <li data-testid="phone-row">
        <form onsubmit={(e) => save(e, p)}>
          <span class="who">
            <b>{p.name}</b>
            {#if here(p)}<span class="tag">Here now</span>{:else if p.kind === 'visitor'}<span class="tag">
                Visitor
              </span>{/if}
          </span>
          {#if saved[p.id]}
            <span class="ok">✓ {saved[p.id]}</span>
          {:else}
            <input
              type="tel"
              autocomplete="off"
              maxlength="32"
              placeholder="0977 123456"
              aria-label="Phone number for {p.name}"
              bind:value={typed[p.id]}
            />
            <button class="btn" disabled={!typed[p.id]?.trim()} aria-label="Save {p.name}'s number">Save</button>
          {/if}
        </form>
        {#if wrong === p.id}<p class="error" role="alert">That number looks too short. Check it and try again.</p>{/if}
      </li>
    {:else}
      <li class="muted">{q ? 'Nobody by that name is missing a number.' : 'Everyone has a phone number.'}</li>
    {/each}
  </ul>
</Modal>

<style>
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0 0 0.6rem;
  }
  input {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    min-width: 0;
  }
  .q {
    width: 100%;
  }
  ul {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
  }
  li {
    padding: 0.55rem 0;
    border-bottom: 1px solid var(--c-border);
  }
  form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .who {
    flex: 1 1 100%;
  }
  form input {
    flex: 1 1 8rem;
  }
  .tag {
    margin-left: 0.4rem;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    background: var(--c-accent);
    font-size: 0.8125rem;
  }
  .ok {
    color: var(--c-ok);
    font-weight: 600;
  }
  .error {
    margin: 0.3rem 0 0;
    color: var(--c-bad);
    font-size: var(--text-sm);
  }
</style>
