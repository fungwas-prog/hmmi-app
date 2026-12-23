<script lang="ts">
  /** "I'm away": the times one will be travelling, so that nobody is put down for a job then. */
  import { churchDate } from '../../../shared/attendance';
  import { shortDate } from '../../../shared/cards';
  import type { CardsData } from '../../lib/data/cards.svelte';

  let { data }: { data: CardsData } = $props();

  const today = churchDate(Date.now());
  // Only what is still to come: a trip that is over is dropped at the next change.
  const times = $derived((data.away[data.personId] ?? []).filter((t) => t.to >= today));
  let from = $state('');
  let to = $state('');
  let error = $state('');
  async function add() {
    error = '';
    if (!from || !to) return void (error = 'Choose the first and the last day you are away');
    if (to < from) return void (error = 'The last day cannot be before the first');
    if (times.length >= 6) return void (error = 'Six times away can be kept: remove one first');
    // (The boxes are emptied at once: dates typed for the next trip while this one is being
    // saved are not wiped.)
    const next = [...times, { from, to }];
    from = to = '';
    await data.setAway(next);
  }
  const span = (t: { from: string; to: string }) =>
    t.from === t.to ? shortDate(t.from) : `${shortDate(t.from)} to ${shortDate(t.to)}`;
</script>

{#if data.personId}
  <details class="drawer" data-testid="away">
    <summary>Going to be away?{times.length ? ` · ${times.map(span).join(', ')}` : ''}</summary>
    <div class="rev">
      <p class="muted">
        Say when you are travelling, so that nobody puts you down for a job on a day you are not here. Everyone who
        plans events can see it.
      </p>
      {#each times as t (t.from + t.to)}
        <div class="actrow" data-testid="away-time">
          <span>Away <b>{span(t)}</b></span>
          <button
            type="button"
            class="btn sm"
            aria-label="Remove: away {span(t)}"
            onclick={() => data.setAway(times.filter((x) => x !== t))}
          >
            Remove
          </button>
        </div>
      {/each}
      <label>First day away <input type="date" bind:value={from} min={today} /></label>
      <label>Last day away <input type="date" bind:value={to} min={from || today} /></label>
      {#if error}<div class="err" role="alert">{error}</div>{/if}
      <button type="button" class="btn btn-primary sm" onclick={add}>
        {times.length ? 'Add another time away' : 'Save'}
      </button>
    </div>
  </details>
{/if}
