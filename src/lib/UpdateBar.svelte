<script lang="ts">
  import { onMount } from 'svelte';

  let ready = $state(false);
  let update: ((reload?: boolean) => Promise<void>) | null = null;

  onMount(async () => {
    // No service worker in the Android app or in development.
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
    const { registerSW } = await import('virtual:pwa-register');
    update = registerSW({
      onNeedRefresh: () => (ready = true),
      // Check for a new version every hour while the app stays open.
      onRegisteredSW: (_url, reg) => reg && setInterval(() => reg.update(), 60 * 60 * 1000),
    });
  });
</script>

{#if ready}
  <div class="bar" role="status">
    <span>New version available.</span>
    <button class="btn btn-primary" onclick={() => update?.(true)}>Tap to refresh</button>
  </div>
{/if}

<style>
  .bar {
    position: fixed;
    inset: auto 0.75rem calc(72px + env(safe-area-inset-bottom)) 0.75rem;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space);
    padding: 0.5rem 0.5rem 0.5rem 1rem;
    border-radius: var(--radius);
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.15);
  }
</style>
