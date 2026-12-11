<script lang="ts">
  import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
  import { getDb, getFns } from '../../lib/firebase';
  import { ELDER_GRANTABLE, ROLES, type Role } from '../../../shared/roles';

  /** App access for one person: Elders grant Member, Usher, Deacon, Care; Admins any role. */
  let {
    personId,
    familyId,
    email: defaultEmail,
    admin,
  }: { personId: string; familyId: string | null; email: string; admin: boolean } = $props();

  const LABEL: Record<Role, string> = {
    member: 'Member',
    usher: 'Usher',
    deacon: 'Deacon',
    care: 'Care team',
    treasurer: 'Treasurer',
    elder: 'Elder',
    admin: 'Admin',
  };
  const grantable = $derived((admin ? ROLES : ELDER_GRANTABLE).filter((r) => r !== 'member'));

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
  }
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
    } catch (err) {
      error = (err as Error).message || 'Could not save. Check the internet and try again.';
    } finally {
      busy = false;
    }
  }
</script>

<details class="more">
  <summary>App access</summary>
  {#if status === 'loading'}
    <p class="hint" aria-busy="true">Checking…</p>
  {:else}
    <p class="hint" data-testid="access-state">
      {status === 'linked'
        ? `Signs in as ${email}.`
        : status === 'waiting'
          ? `Waiting for ${email} to sign in for the first time.`
          : 'No app access yet.'}
    </p>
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
      {#each grantable as r (r)}
        <label class="check"><input type="checkbox" bind:group={roles} value={r} /> {LABEL[r]}</label>
      {/each}
    </fieldset>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if message}<p class="hint" role="status">{message}</p>{/if}
    <div class="row">
      {#if status !== 'none'}
        <button type="button" class="btn" onclick={() => save(true)} disabled={busy}>Remove access</button>
      {/if}
      <button type="button" class="btn btn-primary" onclick={() => save()} disabled={busy}>
        {status === 'none' ? 'Give access' : 'Update access'}
      </button>
    </div>
  {/if}
</details>

<style>
  .row {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
</style>
