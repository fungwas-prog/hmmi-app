<script lang="ts">
  import { here } from './device';
  import { connection } from './connection.svelte';

  const label = $derived(
    connection.sync === 'attention'
      ? 'Something needs attention'
      : !connection.online
        ? `Offline: changes are saved on ${here} and sent later`
        : connection.sync === 'waiting'
          ? 'Sending changes'
          : 'Up to date',
  );
  const tone = $derived(
    connection.sync === 'attention' ? 'bad' : !connection.online || connection.sync === 'waiting' ? 'wait' : 'ok',
  );
</script>

<span class="dot {tone}" role="img" aria-label={label} title={label} data-testid="sync-dot"></span>

<style>
  .dot {
    display: inline-block;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid var(--c-header-ink, var(--c-brand-ink));
  }
  .ok {
    background: var(--c-ok);
  }
  .wait {
    background: var(--c-wait);
  }
  .bad {
    background: var(--c-bad);
  }
</style>
