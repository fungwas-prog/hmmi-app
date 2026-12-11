<script lang="ts">
  import type { User } from 'firebase/auth';
  import { signOutAndWipe } from '../lib/auth';
  import { getFns } from '../lib/firebase';

  let { user }: { user: User } = $props();

  // Members the church Sheet already knows by this email are linked at once (Phase 3 migration).
  let checking = $state(true);
  void (async () => {
    try {
      const [{ httpsCallable }, fns] = await Promise.all([import('firebase/functions'), getFns()]);
      const r = await httpsCallable<unknown, { claimed: boolean }>(fns, 'claimAccess')({});
      // When claimed, the account record changes and the app refreshes its roles by itself.
      if (!r.data.claimed) checking = false;
    } catch {
      checking = false;
    }
  })();
</script>

<main class="unlinked">
  <h1>Almost there</h1>
  <p>
    You are signed in as <strong>{user.email}</strong>, but this account is not linked to a church record yet.
  </p>
  {#if checking}
    <p aria-busy="true">Looking for your record in the church register…</p>
  {:else}
    <p>Ask an Elder or the app administrator to link it. This page updates by itself when they do.</p>
  {/if}
  <button class="btn" onclick={() => signOutAndWipe()}>Use a different account</button>
</main>

<style>
  .unlinked {
    max-width: 32rem;
    margin: 0 auto;
    padding: 3rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: var(--space);
  }
  h1 {
    margin: 0;
    color: var(--c-brand);
    font-size: var(--text-xl);
  }
  p {
    margin: 0;
  }
</style>
