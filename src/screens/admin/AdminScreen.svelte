<script lang="ts">
  import { addDays, churchDate } from '../../../shared/attendance';
  import { showDate } from '../../../shared/dates';
  import { here } from '../../lib/device';
  import Empty from '../../lib/Empty.svelte';
  import { listeners } from '../../lib/listeners';
  import { backTabs } from '../../lib/backTabs.svelte';
  import Icon from '../../lib/Icon.svelte';
  import {
    collection,
    deleteDoc,
    doc,
    limit,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    setDoc,
    Timestamp,
  } from 'firebase/firestore';
  import { usherMessagesUntil } from '../../../shared/messages';
  import { getDb, getFns } from '../../lib/firebase';
  import type { Role } from '../../../shared/roles';
  import { syncFor } from '../../lib/sync/index.svelte';
  import type { SyncEngine } from '../../lib/sync/engine';
  import { DEFAULT_MEETINGS, slugify, takesAttendance, type Meeting } from '../../../shared/attendance';
  import { invite, testCopy } from '../../lib/invite';
  import { DEFAULT_FUNDS, type Fund } from '../../../shared/finance';

  let {
    uid,
    admin,
    onviewas = () => {},
  }: { uid: string; admin: boolean; onviewas?: (roles: Role[]) => void } = $props();

  let reminding = $state(false);
  let reminded = $state('');
  async function remind() {
    reminding = true;
    reminded = '';
    try {
      const { httpsCallable } = await import('firebase/functions');
      const r = await httpsCallable<unknown, { told: number; waiting: number }>(await getFns(), 'morningNow')({});
      reminded = r.data.told
        ? `Sent to ${r.data.told} ${r.data.told === 1 ? 'person' : 'people'}.`
        : r.data.waiting
          ? 'Those with something waiting have already been told today.'
          : 'Nobody with notifications on has anything waiting.';
    } catch (e) {
      reminded = `Could not send: ${(e as Error).message}`;
    }
    reminding = false;
  }

  interface LoggedError {
    id: string;
    message: string;
    where: string;
    device: string;
    at: number;
  }
  interface Account {
    key: string;
    email: string;
    name: string;
    roles: string[];
    signedIn: boolean;
    phone: string | null;
  }

  const ROLE: Record<string, string> = {
    member: 'Member',
    usher: 'Usher',
    deacon: 'Deacon',
    care: 'Care team',
    treasurer: 'Treasurer',
    elder: 'Elder',
    admin: 'Admin',
  };
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  let names = $state<Record<string, string>>({});
  let phones = $state<Record<string, string | null>>({});
  let users = $state<{ id: string; email: string; personId: string | null; roles: string[] }[]>([]);
  let pending = $state<{ email: string; personId: string; roles: string[] }[]>([]);
  // Ushers and thank-you messages: on until a date (the end of that day, church time), or off.
  let ushersUntil = $state(0);
  let umDate = $state(addDays(churchDate(Date.now()), 14));
  let umBusy = $state(false);
  let umSaid = $state('');
  async function setUshers(date: string) {
    umBusy = true;
    umSaid = '';
    try {
      // (Midnight at the end of the day in Lusaka, two hours ahead of UTC.)
      const until = date ? Timestamp.fromMillis(Date.parse(`${addDays(date, 1)}T00:00:00Z`) - 2 * 3600_000) : null;
      await setDoc(doc(await getDb(), 'config', 'messaging'), {
        ushersUntil: until,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      umSaid = date
        ? 'Saved. Ushers see Messages the next time they open the app.'
        : 'Stopped. Only Elders send messages.';
    } catch {
      umSaid = 'It could not be saved. Check the internet and try again.';
    } finally {
      umBusy = false;
    }
  }
  // When each invitation was last sent from this phone (so the same person is not sent it twice in a day).
  let sent = $state<Record<string, string>>(JSON.parse(localStorage.getItem('hmmi:invited') ?? '{}'));
  function markInvited(email: string) {
    sent = { ...sent, [email]: churchDate(Date.now()) };
    localStorage.setItem('hmmi:invited', JSON.stringify(sent));
  }
  let meetings = $state<Meeting[]>([]);
  let funds = $state<Fund[]>([]);
  let savedMeetings = $state('');
  let savedFunds = $state('');
  let loadedMeetings = false;
  let loadedFunds = false;
  let toast = $state('');
  let errors = $state<LoggedError[]>([]);
  let openError = $state('');
  let signingOut = $state('');
  let error = $state('');
  let sync: SyncEngine | null = null;
  const stops = listeners();

  const accounts = $derived<Account[]>(
    [
      ...users
        .filter((u) => u.roles.length)
        .map((u) => ({
          key: u.id,
          email: u.email,
          name: (u.personId && names[u.personId]) || '—',
          roles: u.roles,
          signedIn: true,
          phone: (u.personId && phones[u.personId]) || null,
        })),
      ...pending
        .filter((p) => !users.some((u) => u.email === p.email && u.roles.length))
        .map((p) => ({
          key: p.email,
          email: p.email,
          name: names[p.personId] ?? '—',
          roles: p.roles,
          signedIn: false,
          phone: phones[p.personId] ?? null,
        })),
    ].sort((a, b) => Number(a.signedIn) - Number(b.signedIn) || a.name.localeCompare(b.name)),
  );
  const waiting = $derived(accounts.filter((a) => !a.signedIn).length);
  const meetingsChanged = $derived(JSON.stringify(meetings) !== savedMeetings);
  const fundsChanged = $derived(JSON.stringify(funds) !== savedFunds);

  // Test copy only: become another account to see the app as they do.
  let becoming = $state('');
  async function becomeThem(a: Account) {
    becoming = a.key;
    try {
      const { signInAsAccount } = await import('../../lib/auth');
      await signInAsAccount(a.key);
    } catch (e) {
      becoming = '';
      say(`Could not sign in as ${a.name}: ${(e as Error).message}`);
    }
  }

  /** Signs an account out on every phone (a lost or stolen phone). */
  async function signOutEverywhere(a: Account) {
    if (signingOut !== a.key) {
      signingOut = a.key;
      return say(`Tap again to sign ${a.name} out on every phone`);
    }
    signingOut = '';
    try {
      const { httpsCallable } = await import('firebase/functions');
      await httpsCallable(await getFns(), 'signOutDevices')({ uid: a.key });
      say(`${a.name} is signed out on every phone`);
    } catch (e) {
      say(`Could not sign out: ${(e as Error).message}`);
    }
  }
  async function clearErrors() {
    const db = await getDb();
    await Promise.all(errors.map((e) => deleteDoc(doc(db, 'errorLog', e.id)).catch(() => {})));
  }
  const when = (ms: number) =>
    new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const VIEW_AS: [string, Role[]][] = [
    ['Member', ['member']],
    ['Usher', ['member', 'usher']],
    ['Deacon', ['member', 'deacon']],
    ['Care team', ['member', 'care']],
    ['Treasurer', ['member', 'treasurer']],
    ['Elder', ['member', 'elder']],
  ];

  async function start() {
    const db = await getDb();
    sync = await syncFor(uid);
    stops.push(
      onSnapshot(collection(db, 'people'), (s) => {
        names = Object.fromEntries(s.docs.map((d) => [d.id, String(d.get('name') ?? d.id)]));
        phones = Object.fromEntries(s.docs.map((d) => [d.id, (d.get('phone') as string | null) ?? null]));
      }),
      onSnapshot(
        collection(db, 'users'),
        (s) =>
          (users = s.docs.map((d) => ({
            id: d.id,
            email: String(d.get('email') ?? ''),
            personId: d.get('personId') ?? null,
            roles: (d.get('roles') as string[] | undefined) ?? [],
          }))),
        () => {},
      ),
      ...(admin
        ? [
            onSnapshot(
              query(collection(db, 'errorLog'), orderBy('at', 'desc'), limit(50)),
              (s) =>
                (errors = s.docs.map((d) => ({
                  id: d.id,
                  message: String(d.get('message') ?? ''),
                  where: String(d.get('where') ?? ''),
                  device: String(d.get('device') ?? ''),
                  at: (d.get('at')?.toMillis?.() as number | undefined) ?? Date.now(),
                }))),
              () => {},
            ),
          ]
        : []),
      onSnapshot(
        collection(db, 'pendingAccess'),
        (s) =>
          (pending = s.docs.map((d) => ({
            email: d.id,
            personId: String(d.get('personId') ?? ''),
            roles: (d.get('roles') as string[] | undefined) ?? [],
          }))),
        () => {},
      ),
      onSnapshot(
        doc(db, 'config', 'messaging'),
        (s) => (ushersUntil = usherMessagesUntil(s.get('ushersUntil'), Date.now())),
        () => {},
      ),
      onSnapshot(
        doc(db, 'config', 'meetings'),
        (s) => {
          const list = (s.get('meetings') as Meeting[] | undefined) ?? DEFAULT_MEETINGS;
          // Keep unsaved edits while someone else's change arrives; and rows added before the
          // saved list had come (the page only just opened) stay, after it.
          if (!loadedMeetings) meetings = [...structuredClone(list), ...meetings];
          else if (!meetingsChanged) meetings = structuredClone(list);
          loadedMeetings = true;
          savedMeetings = JSON.stringify(list);
        },
        () => {},
      ),
      onSnapshot(
        doc(db, 'config', 'finance'),
        (s) => {
          const list = (s.get('funds') as Fund[] | undefined) ?? DEFAULT_FUNDS;
          if (!loadedFunds) funds = [...structuredClone(list), ...funds];
          else if (!fundsChanged) funds = structuredClone(list);
          loadedFunds = true;
          savedFunds = JSON.stringify(list);
        },
        () => {},
      ),
    );
  }
  void start();

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 3000);
  }

  function toggleDay(m: Meeting, d: number) {
    m.days = m.days.includes(d) ? m.days.filter((x) => x !== d) : [...m.days, d].sort();
  }

  function addMeeting() {
    meetings.push({ name: '', slug: '', days: [] });
  }

  function addFund() {
    funds.push({ name: '', type: 'Income', description: null, active: true });
  }

  async function saveMeetings() {
    error = '';
    const saved = JSON.parse(savedMeetings || '[]') as Meeting[];
    const out: Meeting[] = [];
    for (const m of $state.snapshot(meetings)) {
      const name = m.name.trim();
      if (!name) return void (error = 'Every meeting needs a name.');
      // A meeting keeps its id once saved: past attendance points at it.
      const slug = m.slug || slugify(name);
      if (out.some((x) => x.slug === slug)) return void (error = `There are two meetings called “${name}”.`);
      out.push({
        name,
        slug,
        days: m.days,
        ...(m.label?.trim() ? { label: m.label.trim() } : {}),
        ...(m.hidden ? { hidden: true } : {}),
        ...(m.attendance === undefined ? {} : { attendance: m.attendance }),
      });
    }
    for (const old of saved) if (!out.some((m) => m.slug === old.slug)) out.push({ ...old, hidden: true }); // never lose one
    try {
      await sync!.submit({ path: 'config/meetings', data: { meetings: out }, label: 'Meetings list', merge: true });
    } catch (e) {
      return void (error = `Could not save: ${(e as Error).message}`);
    }
    meetings = structuredClone(out);
    renaming = '';
    say('Meetings saved');
  }

  async function saveFunds() {
    error = '';
    const out: Fund[] = [];
    for (const f of $state.snapshot(funds)) {
      const name = f.name.trim();
      if (!name) return void (error = 'Every category needs a name.');
      if (out.some((x) => x.name.toLowerCase() === name.toLowerCase()))
        return void (error = `There are two categories called “${name}”.`);
      out.push({ name, type: f.type, description: f.description?.trim() || null, active: f.active });
    }
    try {
      await sync!.submit({ path: 'config/finance', data: { funds: out }, label: 'Finance categories', merge: true });
    } catch (e) {
      return void (error = `Could not save: ${(e as Error).message}`);
    }
    funds = structuredClone(out);
    say('Categories saved');
  }

  const isNewMeeting = (m: Meeting) => !m.slug;
  const isNewFund = (f: Fund) => !(JSON.parse(savedFunds || '[]') as Fund[]).some((x) => x.name === f.name && f.name);
  let sureClear = $state(false);
  const PARTS = [
    ['access', 'Access'],
    ['meetings', 'Meetings'],
    ['categories', 'Categories'],
    ['checks', 'Checks'],
  ] as const;
  let part = $state<(typeof PARTS)[number][0]>('access');
  // The phone's Back returns to the tab one was on before.
  backTabs(
    () => part,
    (v) => (part = v),
  );
  // The saved meeting whose name is being changed (by its id).
  let renaming = $state('');
</script>

<section class="admin" aria-labelledby="admin-title">
  <h2 id="admin-title" class="visually-hidden">Admin</h2>
  <!-- The page in four parts (an Admin; an Elder has the first only). -->
  {#if admin}
    <div class="segs gap" role="tablist" aria-label="Part of Admin">
      {#each PARTS as [k, label] (k)}
        <button role="tab" aria-selected={part === k} class:on={part === k} onclick={() => (part = k)}>
          {label}{k === 'checks' && errors.length ? ` (${errors.length})` : ''}
        </button>
      {/each}
    </div>
  {/if}

  <section class="panel" aria-labelledby="acc-title" hidden={part !== 'access'}>
    <h3 id="acc-title">Who has access ({accounts.length})</h3>
    <p class="muted">To change someone's roles, open their page in People, then App access.</p>
    {#if waiting}
      <p class="waiting" data-testid="waiting-count">
        <b>{waiting} {waiting === 1 ? 'person has' : 'people have'} not signed in yet.</b> Tap Invite: WhatsApp opens with
        the link and the steps ready, for you to send.
      </p>
    {/if}
    <div class="scroll">
      <table class="accounts">
        <thead>
          <tr>
            <th>Name</th><th>Roles</th><th>Account</th><th></th>
          </tr>
        </thead>
        <tbody>
          {#each accounts as a (a.key)}
            <tr>
              <td>
                {a.name}
                <div class="muted small">{a.email}</div>
              </td>
              <td>{a.roles.map((r) => ROLE[r] ?? r).join(', ')}</td>
              <td>{a.signedIn ? 'Signed in' : 'Waiting for first sign-in'}</td>
              <td class="acts">
                {#if !a.signedIn}
                  <a
                    class="btn small btn-primary"
                    href={invite(a.name === '—' ? '' : a.name, a.phone, a.email)}
                    target="_blank"
                    rel="noopener"
                    onclick={() => markInvited(a.email)}
                  >
                    {sent[a.email] ? 'Remind ↗' : 'Invite ↗'}
                  </a>
                  {#if sent[a.email]}<div class="muted small">Sent {showDate(sent[a.email])} from {here}</div>{/if}
                {/if}
                {#if admin && a.signedIn && a.key !== uid && testCopy}
                  <button class="btn small btn-primary" onclick={() => becomeThem(a)} disabled={!!becoming}>
                    {#if becoming === a.key}Signing in…{:else}<Icon name="flask" size={18} /> Sign in as{/if}
                  </button>
                {/if}
                {#if admin && a.signedIn && a.key !== uid}
                  <button class="btn small" onclick={() => signOutEverywhere(a)}>
                    {signingOut === a.key ? 'Sure? Sign out' : 'Sign out phones'}
                  </button>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  {#if admin}
    <section class="panel" aria-labelledby="um-title" hidden={part !== 'access'} data-testid="usher-messages">
      <h3 id="um-title">Ushers and thank-you messages</h3>
      <p class="muted">
        Messages is for Elders. For a time, ushers can be let in to thank those who came to a service or an event. They
        see only “Thank those who came”, not who missed or the birthdays. It ends by itself on the date you choose.
      </p>
      {#if ushersUntil}
        <p role="status">
          <span class="tag ok">On</span> Ushers can send thank-you messages until
          <b>{showDate(churchDate(ushersUntil - 1000), 'longY')}</b>.
        </p>
      {:else}
        <p role="status"><span class="tag">Off</span> Only Elders send messages.</p>
      {/if}
      <div class="um">
        <label>
          Until
          <input type="date" bind:value={umDate} min={churchDate(Date.now())} />
        </label>
        <button class="btn small btn-primary" disabled={umBusy || !umDate} onclick={() => setUshers(umDate)}>
          {ushersUntil ? 'Change the date' : 'Let ushers send them'}
        </button>
        {#if ushersUntil}
          <button class="btn small" disabled={umBusy} onclick={() => setUshers('')}>Stop now</button>
        {/if}
      </div>
      {#if umSaid}<p role="status" class="muted">{umSaid}</p>{/if}
    </section>
    <section class="panel" aria-labelledby="va-title" hidden={part !== 'access'}>
      <h3 id="va-title">View as</h3>
      <p class="muted">See the app as someone with that role sees it: the tabs and screens they have.</p>
      <div class="viewas">
        {#each VIEW_AS as [label, r] (label)}
          <button class="btn small" onclick={() => onviewas(r)}>{label}</button>
        {/each}
      </div>
    </section>

    <section class="panel" aria-labelledby="mr-title" hidden={part !== 'checks'}>
      <h3 id="mr-title">Morning reminder</h3>
      <p class="muted">
        Sent by itself at 07:00 every day: one notification each, to those with notifications on who have something
        waiting (approvals, money to confirm, visits, planner jobs). Nobody gets it twice in a day.
      </p>
      <button class="btn small" disabled={reminding} onclick={remind}>Send today’s reminder now</button>
      {#if reminded}<p role="status">{reminded}</p>{/if}
    </section>

    <section class="panel" aria-labelledby="err-title" hidden={part !== 'checks'}>
      <h3 id="err-title">Error log ({errors.length})</h3>
      {#if !errors.length}
        <Empty icon="check" title="No problems reported"><p>Problems on members’ phones show here.</p></Empty>
      {:else}
        <ul class="errors">
          {#each errors as e (e.id)}
            <li>
              <button class="err" onclick={() => (openError = openError === e.id ? '' : e.id)}>
                <span class="muted small">{when(e.at)} · {e.where}</span>
                <span>{e.message}</span>
              </button>
              {#if openError === e.id}<p class="muted small">{e.device}</p>{/if}
            </li>
          {/each}
        </ul>
        <button
          class="btn small"
          onclick={() => (sureClear ? (clearErrors(), (sureClear = false)) : (sureClear = true))}
          onblur={() => (sureClear = false)}
        >
          {sureClear ? 'Sure? Clear the log' : 'Clear the log'}
        </button>
      {/if}
    </section>

    <section class="panel" aria-labelledby="mt-title" hidden={part !== 'meetings'}>
      <h3 id="mt-title">Meetings</h3>
      <p class="muted">
        What ushers can check people in to. A meeting held on no particular day (a department meeting) shows every day.
        Hide a meeting that is no longer held; its past records stay.
      </p>
      {#each meetings as m, i (i)}
        <div class="row" class:hidden={m.hidden} data-testid="meeting">
          {#if isNewMeeting(m) || renaming === m.slug}
            <input
              bind:value={m.name}
              placeholder="Name, e.g. Youth Meeting"
              aria-label="Meeting name"
              maxlength="60"
            />
          {:else}
            <b>{m.name}</b>
            <button class="btn small btn-quiet" onclick={() => (renaming = m.slug)} aria-label="Rename {m.name}">
              Rename
            </button>
          {/if}
          <div class="days" role="group" aria-label="Days for {m.name || 'the new meeting'}">
            {#each DAYS as d, n (d)}
              <button
                type="button"
                class:on={m.days.includes(n)}
                aria-pressed={m.days.includes(n)}
                onclick={() => toggleDay(m, n)}
              >
                {d}
              </button>
            {/each}
          </div>
          <input
            bind:value={m.label}
            placeholder="e.g. 1st"
            aria-label="Which week (optional)"
            maxlength="20"
            class="label"
          />
          <label class="check">
            <input type="checkbox" checked={!!m.hidden} onchange={(e) => (m.hidden = e.currentTarget.checked)} /> Hidden
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={takesAttendance(m)}
              onchange={(e) => (m.attendance = e.currentTarget.checked)}
            /> Check-In
          </label>
        </div>
      {/each}
      {#if renaming}
        <p class="muted">Notes and receipts already written keep the old name; new ones use the new name.</p>
      {/if}
      <div class="buttons">
        <button class="btn" onclick={addMeeting}>+ Add meeting</button>
        <button class="btn btn-primary" disabled={!meetingsChanged} onclick={saveMeetings}>Save meetings</button>
      </div>
    </section>

    <section class="panel" aria-labelledby="fund-title" hidden={part !== 'categories'}>
      <h3 id="fund-title">Finance categories</h3>
      <p class="muted">Income categories appear on receipts and collections; expense categories on money requests.</p>
      {#each funds as f, i (i)}
        <div class="row" class:hidden={!f.active} data-testid="fund">
          {#if isNewFund(f)}
            <input bind:value={f.name} placeholder="Name" aria-label="Category name" maxlength="60" />
          {:else}
            <b>{f.name}</b>
          {/if}
          <select bind:value={f.type} aria-label="Type of {f.name || 'the new category'}">
            <option>Income</option>
            <option>Expense</option>
          </select>
          <label class="check"><input type="checkbox" bind:checked={f.active} /> In use</label>
        </div>
      {/each}
      <div class="buttons">
        <button class="btn" onclick={addFund}>+ Add category</button>
        <button class="btn btn-primary" disabled={!fundsChanged} onclick={saveFunds}>Save categories</button>
      </div>
    </section>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .admin {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.75rem 1rem;
  }
  .panel h3 {
    margin: 0 0 0.25rem;
    font-size: var(--text-lg);
  }
  .scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    text-align: left;
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid var(--c-border);
    vertical-align: top;
  }
  .acts a {
    text-decoration: none;
  }
  .waiting {
    margin: 0.5rem 0;
    padding: 0.6rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-band);
  }
  /* On a phone each account is a card, so its buttons are always in view. */
  @media (max-width: 640px) {
    .accounts,
    .accounts tbody,
    .accounts tr,
    .accounts td {
      display: block;
    }
    .accounts thead {
      display: none;
    }
    .accounts tr {
      padding: 0.6rem 0;
      border-bottom: 1px solid var(--c-border);
    }
    .accounts td {
      padding: 0.1rem 0;
      border: 0;
      overflow-wrap: anywhere;
    }
    .accounts .acts:not(:empty) {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      padding-top: 0.4rem;
    }
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--c-border);
  }
  .row b {
    min-width: 10rem;
  }
  .row.hidden b {
    color: var(--c-muted);
    text-decoration: line-through;
  }
  .row input:not([type='checkbox']),
  .row select {
    min-height: var(--tap);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0 0.5rem;
    background: var(--c-bg);
  }
  .row .label {
    width: 6rem;
  }
  .panel[hidden] {
    display: none;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 2.8rem));
    gap: 0.25rem;
    max-width: 100%;
  }
  .days button {
    min-height: var(--tap);
    min-width: 0;
    padding: 0;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    cursor: pointer;
  }
  /* What went wrong stays in sight at the foot of the screen, wherever the button was. */
  .error {
    position: sticky;
    bottom: 4.5rem;
    z-index: 5;
    padding: 0.6rem 0.8rem;
    border-radius: var(--radius);
    background: var(--c-surface);
    border: 1px solid var(--c-bad);
    box-shadow: var(--shadow-md);
  }
  .days button.on {
    background: var(--c-brand);
    color: var(--c-brand-ink);
    border-color: transparent;
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
  .small {
    font-size: 0.85rem;
  }
  .viewas {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .errors {
    list-style: none;
    padding: 0;
    margin: 0 0 0.5rem;
  }
  .err {
    display: grid;
    width: 100%;
    text-align: left;
    border: 0;
    border-top: 1px solid var(--c-border);
    background: none;
    color: inherit;
    padding: 0.4rem 0;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
</style>
