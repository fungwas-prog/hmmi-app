<script lang="ts">
  /** "I'm away": the dates one will be travelling, so that nobody is put down for a job then. */
  import { churchDate } from '../../../shared/attendance';
  import { shortDate } from '../../../shared/cards';
  import type { CardsData } from '../../lib/data/cards.svelte';

  let { data }: { data: CardsData } = $props();

  const today = churchDate(Date.now());
  const mine = $derived(data.away[data.personId]);
  const current = $derived(mine && mine.to >= today ? mine : undefined);
  let from = $state('');
  let to = $state('');
  let error = $state('');
  async function save() {
    error = '';
    if (!from || !to) return void (error = 'Choose the first and the last day you are away');
    if (to < from) return void (error = 'The last day cannot be before the first');
    await data.setAway(from, to);
    from = to = '';
  }
</script>

{#if data.personId}
  <details class="drawer" data-testid="away">
    <summary>
      Going to be away?{current ? ` · ${shortDate(current.from)} to ${shortDate(current.to)}` : ''}
    </summary>
    <div class="rev">
      {#if current}
        <p>
          You said you are away from <b>{shortDate(current.from)}</b> to <b>{shortDate(current.to)}</b>. Those who plan
          events see this before putting you down for a job.
        </p>
        <button type="button" class="btn sm" onclick={() => data.setAway('', '')}>I’m not away after all</button>
      {:else}
        <p class="muted">
          Say when you are travelling, so that nobody puts you down for a job on a day you are not here. Everyone who
          plans events can see it.
        </p>
      {/if}
      <label>First day away <input type="date" bind:value={from} min={today} /></label>
      <label>Last day away <input type="date" bind:value={to} min={from || today} /></label>
      {#if error}<div class="err" role="alert">{error}</div>{/if}
      <button type="button" class="btn btn-primary sm" onclick={save}>{current ? 'Change the dates' : 'Save'}</button>
    </div>
  </details>
{/if}
