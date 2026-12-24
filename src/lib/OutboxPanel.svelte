<script lang="ts">
  import { here } from './device';
  import { onMount } from 'svelte';
  import type { Op } from './sync/outbox';
  import { syncFor } from './sync/index.svelte';
  import type { SyncEngine } from './sync/engine';
  import { connection } from './connection.svelte';
  import { closed, opened } from './back';

  let { uid, onclose }: { uid: string; onclose: () => void } = $props();
  let dialog: HTMLDialogElement;
  let sync: SyncEngine | null = null;
  let ops = $state<Op[]>([]);

  async function refresh() {
    if (sync) ops = (await sync.list(['pending', 'attention'])).reverse();
  }
  onMount(() => {
    dialog.showModal();
    // The phone's Back closes the panel.
    step = opened(() => {
      step = 0;
      dialog.close();
    });
    let stop = () => {};
    void syncFor(uid).then((s) => {
      sync = s;
      stop = s.onCounts(() => void refresh());
    });
    return () => {
      stop();
      if (step) closed(step);
    };
  });
  let step = 0;
  const time = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="outbox-title"
  onclose={() => {
    if (step) closed(step);
    step = 0;
    onclose();
  }}
>
  <h2 id="outbox-title">Changes on {here}</h2>
  <p class="state">
    {#if connection.sync === 'attention'}
      Something needs your attention below.
    {:else if !connection.online}
      You are offline. Changes are kept on {here} and sent when the signal returns.
    {:else if connection.sync === 'waiting'}
      Sending changes…
    {:else}
      Everything is sent.
    {/if}
  </p>
  {#if ops.length}
    <ul>
      {#each ops as op (op.opId)}
        <li class:attention={op.state === 'attention'}>
          <div>
            <strong>{op.label}</strong>
            <span class="meta">{time(op.tapAt)} · {op.state === 'attention' ? op.problem : 'Waiting to send'}</span>
          </div>
          {#if op.state === 'attention'}
            <div class="row">
              <button class="btn" onclick={() => sync?.retry(op.opId)}>Retry</button>
              <button class="btn" onclick={() => sync?.discard(op.opId)}>Discard</button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <div class="actions"><button class="btn btn-primary" onclick={() => dialog.close()}>Close</button></div>
</dialog>

<style>
  dialog {
    width: min(32rem, calc(100% - 1.5rem));
    border: 0;
    border-radius: var(--radius);
    padding: 1.25rem;
    background: var(--c-bg);
    color: var(--c-text);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  h2 {
    margin: 0 0 0.5rem;
    font-size: var(--text-lg);
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.5rem;
  }
  li {
    padding: 0.75rem;
    border-radius: var(--radius);
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    display: grid;
    gap: 0.5rem;
  }
  li.attention {
    border-color: var(--c-bad);
  }
  .meta {
    display: block;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .row,
  .actions {
    display: flex;
    gap: 0.5rem;
    justify-content: flex-end;
  }
  .actions {
    margin-top: 1rem;
  }
</style>
