<script lang="ts">
  /**
   * The same amount is already recorded. If someone else recorded it, this person's count is
   * its approval, not a second entry; if they recorded it themselves, someone else approves it.
   */
  import { onMount } from 'svelte';
  import { kwacha, type Entry } from '../../../shared/finance';
  import { confirmIdentity, secondsSinceSignIn } from '../../lib/auth';
  import type { FinanceData } from '../../lib/data/finance.svelte';

  let {
    data,
    uid,
    found,
    onapproved,
    onsave,
    ondrop,
  }: {
    data: FinanceData;
    uid: string;
    found: Entry;
    onapproved: (msg: string) => void;
    /** Save it all the same; `separate` when it is a different amount of money. */
    onsave: (separate: boolean) => void;
    ondrop: () => void;
  } = $props();

  // The form is longer than a phone: bring this into view.
  let box: HTMLElement;
  onMount(() => box.scrollIntoView({ block: 'center' }));

  let busy = $state(false);
  let error = $state('');
  const mine = $derived(found.createdBy === uid);
  const day = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });

  async function approve() {
    error = '';
    // With no signal the entry goes when there is one, and the server counts it as the approval.
    if (!navigator.onLine) return onsave(false);
    busy = true;
    try {
      if ((await secondsSinceSignIn()) > 540) await confirmIdentity();
      await data.approve(found);
      onapproved(`${found.id} approved: ${kwacha(found.amount)}`);
    } catch (e) {
      error = `Could not approve: ${(e as Error).message}`;
    } finally {
      busy = false;
    }
  }
</script>

<div class="double" role="alert" data-testid="double" bind:this={box}>
  <b>This is already entered</b>
  <p>
    {found.id} · {data.who(found)} · {day(found.date)} · {found.fund} · {kwacha(found.amount)}, recorded by
    {mine ? 'you' : 'another Treasurer'}{found.status === 'approved' ? ' and already confirmed' : ''}.
  </p>
  {#if found.status === 'approved'}
    <p>There is nothing more to do.</p>
  {:else if mine}
    <p>It needs someone else to approve it: the other Treasurer, an Elder, or a witness who counted it.</p>
  {:else}
    <p>You counted the same amount, so approve theirs instead of entering it twice.</p>
  {/if}
  {#if error}<p class="bad">{error}</p>{/if}
  <div class="buttons">
    {#if !mine && found.status === 'pending'}
      <button type="button" class="btn btn-primary" disabled={busy} onclick={approve}>✓ Approve theirs</button>
    {:else}
      <button type="button" class="btn btn-primary" onclick={ondrop}>Do not enter it again</button>
    {/if}
    <button type="button" class="btn" disabled={busy} onclick={() => onsave(true)}>
      It is different money: save it
    </button>
  </div>
</div>

<style>
  .double {
    display: grid;
    gap: 0.4rem;
    margin-top: 0.75rem;
    padding: 0.75rem 0.9rem;
    border-radius: var(--radius);
    /* (From the look's own warning colour: readable in every look, light or dark.) */
    background: color-mix(in srgb, var(--c-wait) 18%, var(--c-surface));
    color: var(--c-text);
  }
  p {
    margin: 0;
  }
  .bad {
    color: var(--c-bad);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.25rem;
  }
</style>
