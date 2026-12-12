<script lang="ts">
  import type { User } from 'firebase/auth';
  import { isElder, screensFor, tabsFor, type AccessClaims, type Tab } from '../../shared/roles';
  import { signOutAndWipe } from '../lib/auth';
  import SyncDot from '../lib/SyncDot.svelte';
  import { connection } from '../lib/connection.svelte';

  let { user, access }: { user: User; access: AccessClaims } = $props();

  const TAB_LABELS: Record<Tab, string> = {
    home: 'Home',
    checkin: 'Check-In',
    register: 'Register',
    finance: 'Finance',
    expenses: 'Expenses',
    admin: 'Admin',
    care: 'Care',
    people: 'People',
    hymns: 'Hymns',
    bible: 'Bible',
    more: 'More',
  };
  const ROLE_LABELS: Record<string, string> = {
    member: 'Member',
    usher: 'Usher',
    deacon: 'Deacon',
    care: 'Care team',
    treasurer: 'Treasurer',
    elder: 'Elder',
    admin: 'Admin',
  };

  const tabs = $derived(tabsFor(access.roles));
  // Screens that do not fit in the bar are reached from More.
  const extra = $derived(screensFor(access.roles).filter((t) => !tabs.includes(t)));
  // Reopen on the tab used last (sign-out clears it), so an usher lands straight on Check-In.
  const saved = localStorage.getItem('hmmi:tab') as Tab | null;
  // svelte-ignore state_referenced_locally
  let current = $state<Tab>(saved && screensFor(access.roles).includes(saved) ? saved : 'home');
  function go(tab: Tab) {
    current = tab;
    localStorage.setItem('hmmi:tab', tab);
  }
  let signingOut = $state(false);
  let warnUnsent = $state(false);
  let showOutbox = $state(false);

  async function signOut() {
    // As in Version 55: never lose unsent check-ins by signing out without a warning.
    if (connection.pending > 0 && !warnUnsent) {
      warnUnsent = true;
      return;
    }
    signingOut = true;
    await signOutAndWipe();
  }
</script>

<div class="shell">
  <header>
    <h1>HMMI</h1>
    <button class="dot" onclick={() => (showOutbox = true)} aria-label="Changes on this phone">
      <SyncDot />{#if connection.pending > 0}<span class="count">{connection.pending}</span>{/if}
    </button>
  </header>

  <main id="main" tabindex="-1">
    {#if current === 'home'}
      <section class="card" aria-labelledby="who">
        <h2 id="who">Welcome, {user.displayName ?? user.email}</h2>
        <p>
          Signed in as {user.email}. Your roles:
          <span data-testid="roles">{access.roles.map((r) => ROLE_LABELS[r]).join(', ')}</span>.
        </p>
      </section>
    {:else if current === 'checkin'}
      {#await import('./checkin/CheckInScreen.svelte') then { default: CheckInScreen }}
        <CheckInScreen uid={user.uid} />
      {/await}
    {:else if current === 'hymns'}
      {#await import('./hymns/HymnsScreen.svelte') then { default: HymnsScreen }}
        <HymnsScreen uid={user.uid} elder={isElder(access.roles)} />
      {/await}
    {:else if current === 'bible'}
      {#await import('./bible/BibleScreen.svelte') then { default: BibleScreen }}
        <BibleScreen />
      {/await}
    {:else if current === 'register'}
      {#await import('./register/RegisterScreen.svelte') then { default: RegisterScreen }}
        <RegisterScreen />
      {/await}
    {:else if current === 'people'}
      {#await import('./people/PeopleScreen.svelte') then { default: PeopleScreen }}
        <PeopleScreen uid={user.uid} elder={isElder(access.roles)} admin={access.roles.includes('admin')} />
      {/await}
    {:else if current === 'finance'}
      {#await import('./finance/FinanceScreen.svelte') then { default: FinanceScreen }}
        <FinanceScreen uid={user.uid} />
      {/await}
    {:else if current === 'expenses'}
      {#await import('./expenses/ExpensesScreen.svelte') then { default: ExpensesScreen }}
        <ExpensesScreen
          uid={user.uid}
          roles={access.roles}
          personId={access.personId}
          name={user.displayName ?? user.email ?? ''}
        />
      {/await}
    {:else if current === 'admin'}
      {#await import('./admin/AdminScreen.svelte') then { default: AdminScreen }}
        <AdminScreen uid={user.uid} admin={access.roles.includes('admin')} />
      {/await}
    {:else if current === 'more'}
      {#if extra.length}
        <section class="card" aria-labelledby="more-screens">
          <h2 id="more-screens">Also in the app</h2>
          <div class="extra">
            {#each extra as t (t)}<button class="btn" onclick={() => go(t)}>{TAB_LABELS[t]}</button>{/each}
          </div>
        </section>
      {/if}
      {#if isElder(access.roles)}
        {#await import('./Conflicts.svelte') then { default: Conflicts }}
          <Conflicts uid={user.uid} />
        {/await}
      {/if}
      <section class="card">
        <h2>More</h2>
        {#if warnUnsent}
          <p class="warn" role="alert">
            {connection.pending} change{connection.pending === 1 ? ' is' : 's are'} still waiting to be sent. Connect to the
            internet first, or tap Sign out again to sign out anyway and lose them.
          </p>
        {/if}
        <button class="btn" onclick={signOut} disabled={signingOut}>
          {signingOut ? 'Signing out…' : 'Sign out and remove my data from this phone'}
        </button>
      </section>
    {:else}
      <section class="card">
        <h2>{TAB_LABELS[current]}</h2>
        <p>This screen arrives in a later phase of 2.0.</p>
      </section>
    {/if}
  </main>

  {#if showOutbox}
    {#await import('../lib/OutboxPanel.svelte') then { default: OutboxPanel }}
      <OutboxPanel uid={user.uid} onclose={() => (showOutbox = false)} />
    {/await}
  {/if}

  <nav aria-label="Main">
    {#each tabs as tab (tab)}
      <button
        class:active={current === tab}
        aria-current={current === tab ? 'page' : undefined}
        onclick={() => go(tab)}
      >
        {TAB_LABELS[tab]}
      </button>
    {/each}
  </nav>
</div>

<style>
  .shell {
    display: grid;
    grid-template-rows: auto 1fr auto;
    /* Wide content (the Register grid) scrolls inside its own box, never the whole page. */
    grid-template-columns: minmax(0, 1fr);
    min-height: 100dvh;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(0.5rem + env(safe-area-inset-top)) 1rem 0.5rem;
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  h1 {
    margin: 0;
    font-size: var(--text-lg);
  }
  .dot {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    background: none;
    border: 0;
    color: inherit;
  }
  .count {
    font-size: var(--text-sm);
    font-weight: 700;
  }
  .extra {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .warn {
    color: var(--c-bad);
  }
  main {
    padding: 1rem;
    outline: none;
  }
  .card,
  main :global(.card) {
    max-width: 40rem;
    margin: 0 auto 1rem;
    padding: 1rem 1.25rem;
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .card h2 {
    margin: 0 0 0.5rem;
    font-size: var(--text-lg);
  }
  .card p {
    margin: 0 0 0.75rem;
  }
  nav {
    position: sticky;
    bottom: 0;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    padding-bottom: env(safe-area-inset-bottom);
    border-top: 1px solid var(--c-border);
    background: var(--c-bg);
  }
  nav button {
    min-height: 56px;
    min-width: 0;
    padding: 0 2px;
    white-space: nowrap;
    border: 0;
    background: none;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  nav button.active {
    color: var(--c-brand);
    font-weight: 700;
    box-shadow: inset 0 3px 0 var(--c-brand);
  }
</style>
