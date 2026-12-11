<script lang="ts">
  import type { User } from 'firebase/auth';
  import { signOutAndWipe } from '../lib/auth';

  let { user }: { user: User } = $props();
</script>

<main class="unlinked">
  <h1>Almost there</h1>
  <p>
    You are signed in as <strong>{user.email}</strong>, but this account is not linked to a church record yet.
  </p>
  <p>Ask an Elder or the app administrator to link it. This page updates by itself when they do.</p>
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
