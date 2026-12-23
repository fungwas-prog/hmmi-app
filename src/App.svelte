<script lang="ts">
  import { session } from './lib/session.svelte';
  import SignIn from './screens/SignIn.svelte';
  import Unlinked from './screens/Unlinked.svelte';
  import Shell from './screens/Shell.svelte';
  import UpdateBar from './lib/UpdateBar.svelte';
</script>

<UpdateBar />

{#if session.current.status === 'loading'}
  <main class="center" aria-busy="true">
    <!-- (The crest, as on the sign-in page that may follow: the screen does not jump.) -->
    <img src="/logo-256.png" alt="" width="96" height="96" style="border-radius:50%;background:#fff" />
    <p>{sessionStorage.getItem('hmmi:wiping') ? 'Signing out…' : 'Opening…'}</p>
  </main>
{:else if session.current.status === 'signed-out'}
  <SignIn notice={session.current.notice} />
{:else if session.current.status === 'unlinked'}
  <Unlinked user={session.current.user} />
{:else}
  <Shell user={session.current.user} access={session.current.access} />
{/if}

<style>
  .center {
    display: grid;
    place-items: center;
    align-content: center;
    gap: 0.75rem;
    min-height: 100dvh;
    color: var(--c-muted);
  }
</style>
