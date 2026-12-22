<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
  import { getDb, getFns } from '../../lib/firebase';
  import { invite } from '../../lib/invite';
  import { ELDER_GRANTABLE, ROLES, type Role } from '../../../shared/roles';

  /** App access for one person: Elders grant Member, Usher, Deacon, Care; Admins any role. */
  let {
    personId,
    familyId,
    email: defaultEmail,
    name = '',
    phone = null,
    admin,
    want = [],
    onsaved,
    startOpen = false,
  }: {
    personId: string;
    familyId: string | null;
    email: string;
    /** For the invitation: who they are and their number, if we have it. */
    name?: string;
    phone?: string | null;
    admin: boolean;
    /** Roles to tick already (from Roles: the role their department needs). */
    want?: Role[];
    onsaved?: (message: string) => void;
    /** Open from the start (from Roles); on a person's page it starts closed. */
    startOpen?: boolean;
  } = $props();

  const LABEL: Record<Role, string> = {
    member: 'Member',
    usher: 'Usher',
    deacon: 'Deacon',
    care: 'Care team',
    treasurer: 'Treasurer',
    elder: 'Elder',
    admin: 'Admin',
  };
  const grantable = $derived<Role[]>((admin ? ROLES : ELDER_GRANTABLE).filter((r) => r !== 'member'));

  // svelte-ignore state_referenced_locally
  let open = $state(startOpen);
  let status = $state<'loading' | 'none' | 'linked' | 'waiting'>('loading');
  // svelte-ignore state_referenced_locally
  let email = $state(defaultEmail);
  let roles = $state<Role[]>([]);
  let busy = $state(false);
  let message = $state('');
  let error = $state('');

  async function load() {
    const db = await getDb();
    const link = await getDoc(doc(db, 'personLinks', personId)).catch(() => null);
    const uid = link?.get('uid') as string | undefined;
    if (uid) {
      const user = await getDoc(doc(db, 'users', uid)).catch(() => null);
      email = (user?.get('email') as string) || email;
      roles = ((user?.get('roles') as Role[]) ?? []).filter((r) => r !== 'member');
      status = 'linked';
      addWanted();
      return;
    }
    const waiting = await getDocs(query(collection(db, 'pendingAccess'), where('personId', '==', personId))).catch(
      () => null,
    );
    const w = waiting?.docs[0];
    if (w) {
      email = w.id;
      roles = ((w.get('roles') as Role[]) ?? []).filter((r) => r !== 'member');
      status = 'waiting';
    } else status = 'none';
    addWanted();
  }
  function addWanted() {
    for (const r of want) if (grantable.includes(r) && !roles.includes(r)) roles = [...roles, r];
  }
  const cannot = $derived(want.filter((r) => !grantable.includes(r)));
  void load();

  async function save(remove = false) {
    error = '';
    message = '';
    const e = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return void (error = 'Enter their Google email address');
    busy = true;
    try {
      const { httpsCallable } = await import('firebase/functions');
      const call = httpsCallable<unknown, { pending?: boolean; removed?: boolean }>(await getFns(), 'setAccess');
      const r = await call({ email: e, personId, familyId, roles: remove ? [] : ['member', ...roles] });
      message = remove
        ? 'Access removed.'
        : r.data.pending
          ? `Ready. It applies when they first sign in with ${e}.`
          : 'Saved. Their app updates by itself.';
      await load();
      onsaved?.(message);
    } catch (err) {
      error = (err as Error).message || 'Could not save. Check the internet and try again.';
    } finally {
      busy = false;
    }
  }
</script>

<section class="access" aria-labelledby="access-title-{personId}">
  <h3 id="access-title-{personId}">
    <button type="button" class="toggle" aria-expanded={open} onclick={() => (open = !open)}>
      <span><Icon name="phone" size={18} /> App access</span>
      <span class="state s-{status}" data-testid="access-state">
        {status === 'loading'
          ? 'Checking…'
          : status === 'linked'
            ? `✓ Signs in as ${email}`
            : status === 'waiting'
              ? `Ready: applies when ${email} first signs in`
              : 'No app access yet'}
      </span>
      <span class="chev" aria-hidden="true">{open ? '▴' : '▾'}</span>
    </button>
  </h3>
  {#if status === 'waiting'}
    <p class="invite">
      <a class="btn btn-primary" href={invite(name, phone, email)} target="_blank" rel="noopener">
        Invite on WhatsApp ↗
      </a>
      <span class="hint">Opens with the link and the steps ready, for you to send.</span>
    </p>
  {/if}
  {#if open && status !== 'loading'}
    {#if status === 'none'}<p class="hint">Enter their Google (Gmail) address and choose their roles.</p>{/if}
    <label class="stack">
      Google email
      <input
        bind:value={email}
        type="email"
        inputmode="email"
        autocomplete="off"
        autocapitalize="none"
        disabled={status === 'linked'}
      />
    </label>
    <fieldset>
      <legend>Roles (everyone is a Member)</legend>
      <div class="roles">
        {#each grantable as r (r)}
          <label class="check"><input type="checkbox" bind:group={roles} value={r} /> {LABEL[r]}</label>
        {/each}
      </div>
    </fieldset>
    {#if cannot.length}
      <p class="warn">Only an Admin can give {cannot.map((r) => LABEL[r]).join(' or ')} access.</p>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if message}<p class="hint" role="status">{message}</p>{/if}
    <div class="row">
      {#if status !== 'none'}
        <button type="button" class="btn" onclick={() => save(true)} disabled={busy}>Remove access</button>
      {/if}
      <button type="button" class="btn btn-primary" onclick={() => save()} disabled={busy}>
        {status === 'none' ? 'Give app access' : 'Update access'}
      </button>
    </div>
  {/if}
</section>

<style>
  .access {
    margin-top: 0.75rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--c-border);
    border-left: 4px solid var(--c-brand);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  h3 {
    margin: 0;
    font-size: var(--text-lg);
  }
  .toggle {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.6rem;
    align-items: center;
    min-height: var(--tap);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 700;
    text-align: left;
    cursor: pointer;
  }
  .invite a {
    text-decoration: none;
  }
  .invite {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.75rem;
    margin: 0.5rem 0 0;
  }
  .chev {
    margin-left: auto;
    color: var(--c-muted);
  }
  .state {
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .s-linked {
    color: var(--c-ok);
  }
  .s-none {
    color: var(--c-muted);
    font-weight: 400;
  }
  .roles {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1rem;
  }
  .warn {
    color: var(--c-wait, #b45309);
  }
  .row {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
</style>
