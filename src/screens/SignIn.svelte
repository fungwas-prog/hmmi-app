<script lang="ts">
  import { signInWithGoogle } from '../lib/auth';
  import TestCopyNotice from '../lib/TestCopyNotice.svelte';

  let { notice }: { notice?: string } = $props();
  let busy = $state(false);
  let error = $state('');

  async function signIn() {
    busy = true;
    error = '';
    try {
      await signInWithGoogle();
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      error =
        code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request'
          ? ''
          : code === 'auth/network-request-failed' || !navigator.onLine
            ? 'No internet just now. Try again when you have signal.'
            : navigator.onLine
              ? 'Sign-in did not work. Please try again.'
              : 'You are offline. Connect to the internet to sign in for the first time.';
    } finally {
      busy = false;
    }
  }
</script>

<main class="signin">
  <TestCopyNotice />
  <img class="crest" src="/logo-256.png" alt="Heavenly Messengers Ministries Int'l" width="96" height="96" />
  <h1>HMMI Activity Book</h1>
  <p class="lead">Check-in, register, care and hymns for our church family.</p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  <button class="btn btn-primary big" onclick={signIn} disabled={busy}>
    {busy ? 'Signing in…' : 'Sign in with Google'}
  </button>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <p class="small">
    Use the Google account the church has on record for you. If it does not let you in, ask an Elder to add your email
    address.
  </p>
</main>

<style>
  /* The one thing to do on this page. */
  .big {
    min-height: 56px;
    padding: 0 2rem;
    font-size: var(--text-lg);
  }
  .crest {
    display: block;
    margin: 0 auto 0.75rem;
    border-radius: 50%;
    background: #fff;
    box-shadow: var(--shadow-sm);
  }
  .signin {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space);
    min-height: 100dvh;
    padding: 2rem 1.5rem;
    text-align: center;
  }
  h1 {
    margin: 0;
    font-size: var(--text-xl);
    color: var(--c-brand);
  }
  .lead,
  .small {
    margin: 0;
    color: var(--c-muted);
    max-width: 30rem;
  }
  .small {
    font-size: var(--text-sm);
  }
  .notice {
    margin: 0;
    padding: 0.75rem 1rem;
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .error {
    margin: 0;
  }
</style>
