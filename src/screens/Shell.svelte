<script lang="ts">
  import { getDb } from '../lib/firebase';
  import { listeners } from '../lib/listeners';
  import { usherMessagesUntil } from '../../shared/messages';
  import { device, here } from '../lib/device';
  import { THEMES, theme } from '../lib/theme.svelte';
  import TestCopyNotice from '../lib/TestCopyNotice.svelte';
  import type { User } from 'firebase/auth';
  import { canMerge, isElder, screensFor, tabsFor, type AccessClaims, type Role, type Tab } from '../../shared/roles';
  import type { Ref } from '../../shared/bible';
  import BiblePeek from '../lib/BiblePeek.svelte';
  import Icon from '../lib/Icon.svelte';
  import { signOutAndWipe } from '../lib/auth';
  import SyncDot from '../lib/SyncDot.svelte';
  import { connection } from '../lib/connection.svelte';
  import { closed, opened } from '../lib/back';
  import { startBackgroundDownloads } from '../lib/content/background';
  import { myName } from '../lib/me';
  import { disablePush, enablePush, onPushTap, pushOn, pushSupported, refreshPush } from '../lib/push';

  startBackgroundDownloads();
  void refreshPush();

  let { user, access }: { user: User; access: AccessClaims } = $props();

  const TAB_LABELS: Record<Tab, string> = {
    home: 'Home',
    checkin: 'Check-In',
    register: 'Register',
    finance: 'Finance',
    expenses: 'Approvals',
    admin: 'Admin',
    messages: 'Messages',
    deacons: 'Deacons',
    cells: 'Cells',
    roles: 'Roles',
    library: 'Library',
    care: 'Care',
    people: 'People',
    hymns: 'Hymns',
    bible: 'Bible',
    planner: 'Planner',
    guide: 'Guide',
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

  // An Admin can see the app as a role sees it (Admin → View as), until they stop.
  const realAdmin = $derived(access.roles.includes('admin'));
  let viewAs = $state<Role[] | null>(
    (() => {
      try {
        return JSON.parse(sessionStorage.getItem('hmmi:view-as') ?? 'null');
      } catch {
        return null;
      }
    })(),
  );
  const roles = $derived(realAdmin && viewAs ? viewAs : access.roles);
  function setViewAs(r: Role[] | null) {
    viewAs = r;
    if (r) sessionStorage.setItem('hmmi:view-as', JSON.stringify(r));
    else sessionStorage.removeItem('hmmi:view-as');
    go(r ? 'home' : 'admin');
  }
  // On a computer the sidebar has room for every screen; a phone's bar has five and More.
  // Every screen is listed at the side on a computer, and on a tablet tall enough to hold
  // them (portrait); otherwise five tabs, with the rest under More.
  const wideQuery = matchMedia('(min-width: 1024px), (min-width: 720px) and (min-height: 900px)');
  let wide = $state(wideQuery.matches);
  wideQuery.addEventListener('change', (e) => (wide = e.matches));
  // For a time an Admin sets, ushers too have Messages (to thank those who came).
  let ushersUntil = $state(0);
  let clock = $state(Date.now());
  const grantStops = listeners();
  // (The database's own code is fetched with the database, not with the app's first page.)
  void Promise.all([getDb(), import('firebase/firestore')]).then(([db, { doc, onSnapshot }]) =>
    grantStops.push(
      onSnapshot(
        doc(db, 'config', 'messaging'),
        (s) => ((ushersUntil = usherMessagesUntil(s.get('ushersUntil'), Date.now())), (clock = Date.now())),
        () => {},
      ),
    ),
  );
  const grants = $derived({ usherMessages: ushersUntil > clock });
  const tabs = $derived(wide ? [...screensFor(roles, grants), 'more' as Tab] : tabsFor(roles, grants));
  // Screens that do not fit in the bar are reached from More.
  const extra = $derived(screensFor(roles, grants).filter((t) => !tabs.includes(t)));
  // A computer's side menu lists every screen: in groups, each under a small heading.
  const GROUPS: [string, Tab[]][] = [
    ['', ['home']],
    ['Worship', ['hymns', 'bible', 'library']],
    ['Attendance', ['checkin', 'register', 'people', 'messages']],
    ['Money', ['finance', 'expenses']],
    ['Serving', ['care', 'cells', 'planner', 'deacons', 'roles']],
    ['The app', ['admin', 'guide', 'more']],
  ];
  const menu = $derived.by((): { tab: Tab; head: string }[] => {
    if (!wide) return tabs.map((tab) => ({ tab, head: '' }));
    const out: { tab: Tab; head: string }[] = [];
    for (const [name, list] of GROUPS)
      list.filter((t) => tabs.includes(t)).forEach((tab, i) => out.push({ tab, head: i ? '' : name }));
    for (const tab of tabs) if (!out.some((o) => o.tab === tab)) out.push({ tab, head: '' });
    return out;
  });
  // Reopen on the tab used last (sign-out clears it), so an usher lands straight on Check-In.
  const saved = localStorage.getItem('hmmi:tab') as Tab | null;
  // svelte-ignore state_referenced_locally
  let current = $state<Tab>(saved && screensFor(roles).includes(saved) ? saved : 'home');
  // On a phone, a screen opened from More: the header offers the way back, and More stays lit.
  const inExtra = $derived(!wide && extra.includes(current));
  const headerTitle = $derived(
    current === 'home' ? 'HMMI' : wide && current === 'more' ? 'Account' : TAB_LABELS[current],
  );
  // The Bible opened from a reading: the passage panel, and the Bible as a layer (below).
  let bibleAt = $state<Ref | null>(null);
  let peek = $state<Ref | null>(null);
  let bibleOver = $state<Ref | null>(null);
  // Each screen gone to is a step Back returns from; going Home starts afresh, so that Back
  // on Home leaves the app as it always did.
  let steps: { id: number; from: Tab }[] = [];
  function show(tab: Tab) {
    current = tab;
    localStorage.setItem('hmmi:tab', tab);
    window.scrollTo({ top: 0 });
  }
  function go(tab: Tab) {
    if (bibleOver || peek) closeLayer();
    const from = current;
    if (tab === from) return show(tab);
    const last = steps.at(-1);
    if (tab === 'home') {
      for (const s of steps) closed(s.id);
      steps = [];
    } else if (last && last.from === tab) {
      // Gone back by a button on the screen (“Back to More”): that step is taken away, not added to.
      steps = steps.slice(0, -1);
      closed(last.id);
    } else {
      const id = opened(() => {
        steps = steps.filter((x) => x.id !== id);
        show(from);
      });
      steps = [...steps, { id, from }];
    }
    show(tab);
  }
  // A tapped notification opens its screen.
  void onPushTap((t) => {
    if (screensFor(roles, grants).includes(t as Tab)) go(t as Tab);
  });
  // The name the church knows this person by (for "by …" lines).
  // svelte-ignore state_referenced_locally
  let churchName = $state(user.displayName ?? user.email ?? '');
  // svelte-ignore state_referenced_locally
  void myName(access.personId, churchName).then((n) => (churchName = n));
  // Test copy: signed in as someone else by an Admin (Admin → Sign in as).
  let testingAs = $state(false);
  // svelte-ignore state_referenced_locally
  void user.getIdTokenResult().then((t) => (testingAs = t.claims.testAs === true));
  let push = $state(pushOn());
  let pushMsg = $state('');
  async function togglePush() {
    if (push) {
      await disablePush();
      push = false;
      pushMsg = `Notifications are off for ${here}.`;
    } else {
      pushMsg = 'Turning on…';
      pushMsg = await enablePush();
      push = pushOn();
    }
  }
  /**
   * A scripture tapped in a reading (a study, notes, a devotion) opens over the page,
   * so the reader keeps their place: first a panel with the passage, then, if they
   * want, the whole Bible as a layer with "Back" to the page as they left it.
   */
  // The phone's Back closes the panel or the layer (not the app): each is a history entry.
  let bibleStep = 0;
  function openBible(ref: Ref) {
    if (!peek && !bibleOver)
      bibleStep = opened(() => {
        bibleStep = 0;
        peek = bibleOver = null;
      });
    peek = ref;
  }
  function openFull(ref: Ref) {
    peek = null;
    if (current === 'bible') {
      bibleAt = ref;
      closeLayer();
    } else bibleOver = ref;
  }
  function closeLayer() {
    if (bibleStep) closed(bibleStep);
    bibleStep = 0;
    peek = bibleOver = null;
  }
  let signingOut = $state(false);
  let warnUnsent = $state(false);
  let showOutbox = $state(false);
  // The “?”: help for the page open now.
  let showHelp = $state(false);
  // One search for the whole app. What it finds opens its screen afresh, even the one open now.
  let showFind = $state(false);
  // Once a page is scrolled, its floating + button draws in to a small round one (app.css).
  $effect(() => {
    const mark = () => document.body.classList.toggle('scrolled', scrollY > 120);
    addEventListener('scroll', mark, { passive: true });
    mark();
    return () => removeEventListener('scroll', mark);
  });
  let jumps = $state(0);
  function jump(tab: Tab) {
    jumps++;
    go(tab);
  }
  // A hymn number tapped anywhere (a programme item, service notes): Hymns opens at it.
  $effect(() => {
    const open = (e: Event) => {
      const { n, book } = (e as CustomEvent<{ n: number; book?: string }>).detail;
      sessionStorage.setItem('hmmi:open-hymn-no', JSON.stringify({ n, book }));
      jump('hymns');
    };
    addEventListener('hmmi:hymn', open);
    return () => removeEventListener('hmmi:hymn', open);
  });

  let sureEverywhere = $state(false);
  async function everywhere() {
    if (!sureEverywhere) return void (sureEverywhere = true);
    signingOut = true;
    try {
      const [{ httpsCallable }, { getFns }] = await Promise.all([
        import('firebase/functions'),
        import('../lib/firebase'),
      ]);
      await httpsCallable(await getFns(), 'signOutDevices')({});
    } catch {
      /* Offline: this phone signs out now; the others when the change reaches them. */
    }
    await signOutAndWipe();
  }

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

<!-- A screen that could not be fetched (no signal, and not yet kept on this phone). -->
{#snippet cantOpen()}
  <div class="cant" role="alert">
    <b>This screen could not be opened.</b>
    <p>
      {connection.online
        ? 'Something went wrong fetching it. Check the internet and try again.'
        : `There is no internet, and this screen is not on ${here} yet. Open it once where there is a signal, and after that it works offline.`}
    </p>
    <button class="btn" onclick={() => location.reload()}>Try again</button>
  </div>
{/snippet}

{#snippet loading()}
  <section class="card skeleton" aria-busy="true" aria-label="Loading screen">
    <div class="sk-line sk-title"></div>
    <div class="sk-line"></div>
    <div class="sk-line sk-short"></div>
  </section>
{/snippet}

<div class="shell">
  <header>
    <div class="title">
      {#if inExtra}
        <button class="back" onclick={() => go('more')} aria-label="Back to More">
          <Icon name="back" size={22} />
        </button>
      {/if}
      <h1>{headerTitle}</h1>
    </div>
    <div class="head-tools">
      <button class="help-btn" onclick={() => (showFind = true)} aria-label="Search the app" title="Search">
        <Icon name="search" size={24} />
      </button>
      <button class="help-btn" onclick={() => (showHelp = true)} aria-label="Help for this page" title="Help">
        <span class="q" aria-hidden="true">?</span>
      </button>
      <button class="dot" onclick={() => (showOutbox = true)} aria-label="Changes on {here}">
        <SyncDot />{#if connection.pending > 0}<span class="count">{connection.pending}</span>{/if}
      </button>
    </div>
  </header>

  <main id="main" tabindex="-1">
    {#if testingAs}
      <p class="viewing" role="status">
        <Icon name="flask" size={18} />
        <span>
          Signed in as {churchName} for testing. Sign out (More) and sign in again to go back to your own account.
        </span>
      </p>
    {/if}
    {#if realAdmin && viewAs}
      <p class="viewing" role="status">
        <Icon name="eye" size={18} />
        <span>
          Viewing as {viewAs
            .filter((r) => r !== 'member')
            .map((r) => ROLE_LABELS[r])
            .join(', ') || 'Member'}: the tabs and screens they have.
        </span>
        <button class="btn small" onclick={() => setViewAs(null)}>Stop</button>
      </p>
    {/if}
    <TestCopyNotice />
    {#key jumps}
      {#if current === 'home'}
        {#await import('./home/Home.svelte')}
          {@render loading()}
        {:then { default: Home }}
          <Home
            uid={user.uid}
            elder={isElder(roles)}
            personId={access.personId}
            {roles}
            roleLabels={roles.map((r) => ROLE_LABELS[r]).join(', ')}
            fallbackName={user.displayName ?? user.email ?? ''}
            ongo={go}
            onbible={openBible}
          />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'checkin'}
        {#await import('./checkin/CheckInScreen.svelte')}
          {@render loading()}
        {:then { default: CheckInScreen }}
          <CheckInScreen uid={user.uid} onregister={() => go('register')} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'hymns'}
        {#await import('./hymns/HymnsScreen.svelte')}
          {@render loading()}
        {:then { default: HymnsScreen }}
          <HymnsScreen uid={user.uid} elder={isElder(roles)} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'bible'}
        {#await import('./bible/BibleScreen.svelte')}
          {@render loading()}
        {:then { default: BibleScreen }}
          <BibleScreen open={bibleAt} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'register'}
        {#await import('./register/RegisterScreen.svelte')}
          {@render loading()}
        {:then { default: RegisterScreen }}
          <RegisterScreen uid={user.uid} {roles} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'people'}
        {#await import('./people/PeopleScreen.svelte')}
          {@render loading()}
        {:then { default: PeopleScreen }}
          <PeopleScreen
            uid={user.uid}
            elder={isElder(roles)}
            merger={canMerge(roles)}
            admin={roles.includes('admin')}
          />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'finance'}
        {#await import('./finance/FinanceScreen.svelte')}
          {@render loading()}
        {:then { default: FinanceScreen }}
          <FinanceScreen
            uid={user.uid}
            {roles}
            personId={access.personId}
            name={user.displayName ?? user.email ?? ''}
            ongo={go}
          />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'expenses'}
        {#await import('./expenses/ExpensesScreen.svelte')}
          {@render loading()}
        {:then { default: ExpensesScreen }}
          <ExpensesScreen
            uid={user.uid}
            {roles}
            personId={access.personId}
            name={user.displayName ?? user.email ?? ''}
            ongo={go}
          />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'care'}
        {#await import('./care/CareScreen.svelte')}
          {@render loading()}
        {:then { default: CareScreen }}
          <CareScreen uid={user.uid} {roles} personId={access.personId} name={user.displayName ?? user.email ?? ''} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'cells'}
        {#await import('./cells/Cells.svelte')}
          {@render loading()}
        {:then { default: Cells }}
          <Cells uid={user.uid} {roles} personId={access.personId} onbible={openBible} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'deacons'}
        {#await import('./deacons/Deacons.svelte')}
          {@render loading()}
        {:then { default: Deacons }}
          <Deacons uid={user.uid} {roles} personId={access.personId} name={user.displayName ?? user.email ?? ''} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'library'}
        {#await import('./library/Library.svelte')}
          {@render loading()}
        {:then { default: Library }}
          <Library uid={user.uid} {roles} onbible={openBible} name={churchName} personId={access.personId} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'guide'}
        {#await import('./guide/Guide.svelte')}
          {@render loading()}
        {:then { default: Guide }}
          <Guide {roles} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'planner'}
        {#await import('./cards/CardsScreen.svelte')}
          {@render loading()}
        {:then { default: Planner }}
          <Planner uid={user.uid} {roles} name={churchName} personId={access.personId} ongo={go} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'roles'}
        {#await import('./roles/Roles.svelte')}
          {@render loading()}
        {:then { default: Roles }}
          <Roles uid={user.uid} admin={roles.includes('admin')} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'messages'}
        {#await import('./messages/Messages.svelte')}
          {@render loading()}
        {:then { default: Messages }}
          <Messages uid={user.uid} limited={!isElder(roles)} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'admin'}
        {#await import('./admin/AdminScreen.svelte')}
          {@render loading()}
        {:then { default: AdminScreen }}
          <AdminScreen uid={user.uid} admin={roles.includes('admin')} onviewas={setViewAs} />
        {:catch}
          {@render cantOpen()}
        {/await}
      {:else if current === 'more'}
        {#if extra.length}
          <section class="card" aria-labelledby="more-screens">
            <h2 id="more-screens">Also in the app</h2>
            <div class="extra">
              {#each extra as t (t)}
                <button class="tile" onclick={() => go(t)}>
                  <span class="tile-icon"><Icon name={t} size={26} /></span>
                  {TAB_LABELS[t]}
                </button>
              {/each}
            </div>
          </section>
        {/if}
        {#if isElder(roles)}
          {#await import('./Conflicts.svelte') then { default: Conflicts }}
            <Conflicts uid={user.uid} />
          {/await}
        {/if}
        <section class="card" aria-labelledby="look-title">
          <h2 id="look-title">Look</h2>
          <p class="muted">Choose how the app looks on {here}. It changes at once.</p>
          <div class="looks" role="radiogroup" aria-label="Look">
            {#each THEMES as t (t.id)}
              <button
                role="radio"
                aria-checked={theme.id === t.id}
                class:on={theme.id === t.id}
                onclick={() => theme.set(t.id)}
              >
                <span class="sw" aria-hidden="true">
                  {#each t.swatch as c (c)}<i style="background:{c}"></i>{/each}
                </span>
                <span class="lk"><b>{t.name}</b><small>{t.note}</small></span>
              </button>
            {/each}
          </div>
        </section>
        {#if pushSupported()}
          <section class="card" aria-labelledby="push-title">
            <h2 id="push-title" class="with-icon"><Icon name="bell" size={20} /> Notifications</h2>
            <p class="muted">
              Announcements, and anything waiting for you: requests for money, care requests, news on your own requests.
            </p>
            <button class="btn" class:btn-primary={!push} onclick={togglePush}>
              {push ? `Turn off on ${here}` : 'Turn on notifications'}
            </button>
            {#if pushMsg}<p role="status">{pushMsg}</p>{/if}
          </section>
        {/if}
        <section class="card">
          <h2>Account</h2>
          {#if warnUnsent}
            <p class="warn" role="alert">
              {connection.pending} change{connection.pending === 1 ? ' is' : 's are'} still waiting to be sent. Connect to
              the internet first, or tap Sign out again to sign out anyway and lose them.
            </p>
          {/if}
          <p class="who">Signed in as <b>{churchName}</b></p>
          <div class="acct">
            <button class="btn" onclick={signOut} disabled={signingOut}>
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
            <p class="muted">Signing out removes your data from {here}.</p>
          </div>
          <div class="acct">
            <button class="btn" onclick={everywhere} disabled={signingOut}>
              {sureEverywhere
                ? 'Sure? Sign out everywhere'
                : device === 'phone'
                  ? 'Sign out on all my phones'
                  : 'Sign out everywhere'}
            </button>
            <p class="muted">Lost a phone? Each phone removes your data the next time it is online.</p>
          </div>
        </section>
      {:else}
        <section class="card">
          <h2>{TAB_LABELS[current]}</h2>
          <p>This screen arrives in a later phase of 2.0.</p>
        </section>
      {/if}
    {/key}
  </main>

  {#if showFind}
    {#await import('../lib/Find.svelte') then { default: Find }}
      <Find
        uid={user.uid}
        {roles}
        personId={access.personId}
        labels={TAB_LABELS}
        onjump={jump}
        onbible={(ref) => {
          bibleAt = ref;
          go('bible');
        }}
        onclose={() => (showFind = false)}
      />
    {/await}
  {/if}

  {#if peek}
    <BiblePeek at={peek} onclose={closeLayer} onopen={openFull} />
  {/if}

  {#if bibleOver}
    <div class="over" role="dialog" aria-modal="true" aria-label="Bible">
      <div class="overbar">
        <button class="btn" onclick={closeLayer}>← Back to {TAB_LABELS[current]}</button>
      </div>
      {#await import('./bible/BibleScreen.svelte')}
        {@render loading()}
      {:then { default: BibleScreen }}
        <BibleScreen open={bibleOver} />
      {/await}
    </div>
  {/if}

  {#if showHelp}
    {#await import('../lib/PageHelp.svelte') then { default: PageHelp }}
      <PageHelp
        tab={current}
        title={headerTitle === 'HMMI' ? 'Home' : headerTitle}
        {roles}
        onclose={() => (showHelp = false)}
        onguide={() => {
          showHelp = false;
          go('guide');
        }}
      />
    {/await}
  {/if}

  {#if showOutbox}
    {#await import('../lib/OutboxPanel.svelte') then { default: OutboxPanel }}
      <OutboxPanel uid={user.uid} onclose={() => (showOutbox = false)} />
    {/await}
  {/if}

  <nav aria-label="Main" class="immerse-hide">
    {#each menu as { tab, head } (tab)}
      {#if head}<span class="grp" aria-hidden="true"><span>{head}</span></span>{/if}
      {@const isActive = current === tab || (tab === 'more' && inExtra)}
      <button class:active={isActive} aria-current={current === tab ? 'page' : undefined} onclick={() => go(tab)}>
        <Icon name={wide && tab === 'more' ? 'account' : tab} size={22} active={isActive} />
        <span class="label">{wide && tab === 'more' ? 'Account' : TAB_LABELS[tab]}</span>
      </button>
    {/each}
  </nav>
</div>

<style>
  .cant {
    max-width: 30rem;
    margin: 2rem auto;
    padding: 1rem 1.1rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    display: grid;
    gap: 0.5rem;
    justify-items: start;
  }
  .cant p {
    margin: 0;
    color: var(--c-muted);
  }
  .shell {
    display: grid;
    grid-template-rows: auto 1fr auto;
    /* Wide content (the Register grid) scrolls inside its own box, never the whole page. */
    grid-template-columns: minmax(0, 1fr);
    min-height: 100dvh;
  }
  .who {
    margin: 0 0 0.75rem;
  }
  .acct {
    display: grid;
    justify-items: start;
    gap: 0.35rem;
    margin-top: 0.75rem;
  }
  .acct p {
    margin: 0;
  }
  .looks {
    display: grid;
    /* Two by two, so the four keep the same size. */
    grid-template-columns: repeat(2, minmax(0, 1fr));
    max-width: 34rem;
    gap: 0.5rem;
  }
  .looks button {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.55rem 0.7rem;
    border: 2px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    text-align: left;
  }
  .looks button.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
  }
  .sw {
    flex: none;
    display: flex;
    overflow: hidden;
    width: 42px;
    height: 42px;
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 0.12);
  }
  .sw i {
    flex: 1;
  }
  .lk {
    display: grid;
    min-width: 0;
  }
  .lk small {
    color: var(--c-muted);
  }
  header {
    border-bottom: var(--header-line, 0);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(0.5rem + env(safe-area-inset-top)) 1rem 0.5rem;
    background: var(--c-header-bg);
    color: var(--c-header-ink);
    box-shadow: var(--shadow-sm);
  }
  h1 {
    margin: 0;
    font-size: var(--text-lg);
  }
  .title {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    min-width: 0;
  }
  .title h1 {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .back {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-left: -0.5rem;
    background: none;
    border: 0;
    color: inherit;
    border-radius: var(--radius);
  }
  @media (hover: hover) {
    .back:hover {
      background: rgb(255 255 255 / 0.14);
    }
  }
  .skeleton {
    display: grid;
    gap: 0.75rem;
  }
  .sk-line {
    height: 0.95rem;
    border-radius: 6px;
    background: var(--c-border);
    opacity: 0.6;
    animation: sk-pulse 1.2s ease-in-out infinite;
  }
  .sk-title {
    height: 1.35rem;
    width: 45%;
  }
  .sk-short {
    width: 68%;
  }
  @keyframes sk-pulse {
    0%,
    100% {
      opacity: 0.45;
    }
    50% {
      opacity: 0.85;
    }
  }
  .head-tools {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }
  /* A round “?” in the header, with a full 44px to tap. */
  .help-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .help-btn .q {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 999px;
    box-shadow: inset 0 0 0 2px color-mix(in srgb, currentColor 75%, transparent);
    font-weight: 800;
    font-size: 1rem;
    line-height: 1;
  }
  .help-btn:hover .q,
  .help-btn:focus-visible .q {
    background: color-mix(in srgb, currentColor 16%, transparent);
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
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
    gap: 0.6rem;
  }
  /* A phone: three to a row, so Look, Notifications and Sign out are closer below. */
  @media (max-width: 600px) {
    .extra {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.45rem;
    }
    .extra .tile {
      padding: 0.6rem 0.2rem 0.55rem;
      font-size: var(--text-sm);
    }
    .extra .tile-icon {
      width: 38px;
      height: 38px;
    }
  }
  .tile {
    display: grid;
    justify-items: center;
    gap: 0.3rem;
    padding: 0.8rem 0.4rem 0.7rem;
    border: 1px solid var(--c-border);
    border-radius: 14px;
    background: var(--c-bg);
    color: inherit;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    transition:
      transform 0.1s,
      box-shadow 0.1s;
  }
  .tile:focus-visible {
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.08);
  }
  @media (hover: hover) {
    .tile:hover {
      box-shadow: 0 2px 10px rgb(0 0 0 / 0.08);
    }
  }
  .tile:active {
    transform: scale(0.97);
  }
  .tile-icon {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: var(--c-accent);
    color: var(--c-brand);
  }
  .with-icon {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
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
    border: 1px solid var(--c-border);
    border-radius: var(--radius-lg);
    background: var(--c-surface);
    box-shadow: var(--shadow-sm);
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
    /* Above content that sticks inside a screen (the Register's names column). */
    z-index: 30;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    padding-bottom: env(safe-area-inset-bottom);
    border-top: 1px solid var(--c-border);
    background: var(--c-bg);
  }
  nav button {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: 56px;
    min-width: 0;
    padding: 4px 2px;
    border: 0;
    background: none;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .label {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  nav button.active {
    color: var(--c-brand);
    font-weight: 700;
    box-shadow: inset 0 3px 0 var(--c-brand);
  }
  /* Small phones: five tabs in 360 px, and slightly narrower margins. */
  @media (max-width: 420px) {
    main {
      padding: 0.85rem 0.75rem;
    }
    nav button {
      font-size: 0.8125rem;
    }
  }
  /*
   * Tablets and computers: the tabs move to the side, so the page keeps its full height.
   * Portrait tablets (720–1023 px) get a narrow rail of icons with their names; big tablets
   * in landscape and computers a full menu. Taps stay 44 px or more throughout.
   */
  @media (min-width: 720px) {
    .shell {
      grid-template-columns: 5.5rem minmax(0, 1fr);
      grid-template-rows: auto 1fr;
      grid-template-areas: 'header header' 'nav main';
    }
    header {
      grid-area: header;
    }
    main {
      grid-area: main;
      padding: 1.15rem 1.35rem;
    }
    nav {
      grid-area: nav;
      position: sticky;
      top: 0;
      bottom: auto;
      align-self: start;
      grid-auto-flow: row;
      grid-auto-columns: auto;
      height: calc(100dvh - 3.5rem);
      padding: 0.75rem 0.35rem;
      border-top: 0;
      border-right: 1px solid var(--c-border);
      align-content: start;
      gap: 0.35rem;
      /* Every screen is listed here on a computer: scroll on a short screen. */
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    nav button {
      min-height: 56px;
      border-radius: var(--radius);
      font-size: 0.8125rem;
    }
    nav button.active {
      background: var(--c-accent);
      box-shadow: inset 3px 0 0 var(--c-brand);
    }
    /* Between groups: a fine line on the narrow rail, a small heading on the wide menu. */
    .grp {
      display: block;
      margin: 0.3rem 0.6rem 0.1rem;
      border-top: 1px solid var(--c-border);
    }
    .grp span {
      display: none;
    }
  }
  @media (min-width: 1024px) {
    .grp {
      margin: 0.7rem 0.75rem 0.15rem;
      border: 0;
    }
    /* With a mouse the rows can be closer: every screen and its heading fit a small laptop. */
    @media (hover: hover) {
      .shell nav button {
        min-height: 34px;
      }
      .grp {
        margin-top: 0.35rem;
      }
    }
    .grp span {
      display: block;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--c-muted);
    }
    .shell {
      grid-template-columns: 13.5rem minmax(0, 1fr);
    }
    main {
      padding: 1.35rem 1.75rem;
    }
    nav {
      padding: 0.75rem 0.5rem;
      gap: 2px;
    }
    nav button {
      flex-direction: row;
      justify-content: flex-start;
      gap: 0.75rem;
      min-height: var(--tap);
      padding: 0 0.75rem;
      font-size: var(--text);
    }
  }
  @media (min-width: 1400px) {
    main {
      padding: 1.5rem 2.25rem;
    }
  }
  /* A phone held sideways: little height, so the header and the rail are kept slim. */
  @media (min-width: 720px) and (max-height: 500px) {
    header {
      padding-top: calc(0.2rem + env(safe-area-inset-top));
      padding-bottom: 0.2rem;
    }
    main {
      padding: 0.7rem 1rem;
    }
    nav {
      height: calc(100dvh - 2.9rem);
      padding: 0.3rem 0.3rem;
      gap: 0.1rem;
    }
    nav button {
      min-height: 46px;
    }
  }
  /* Hover only where there is a mouse: on a touchscreen it would stay lit after a tap. */
  @media (min-width: 720px) and (hover: hover) {
    nav button:hover {
      background: var(--c-accent);
    }
  }
  .viewing {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin: 0 0 0.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .viewing .small {
    min-height: var(--tap);
    padding: 0 0.8rem;
  }
  .over {
    position: fixed;
    inset: 0;
    /* Above the tab bar (30). */
    z-index: 50;
    overflow-y: auto;
    background: var(--c-bg);
    padding: 0 0.75rem 6rem;
  }
  .overbar {
    position: sticky;
    top: 0;
    z-index: 2;
    padding: 0.6rem 0;
    background: var(--c-bg);
  }
</style>
