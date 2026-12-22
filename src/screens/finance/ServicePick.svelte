<script lang="ts">
  /**
   * The gathering money was given at. It follows the date: the service held that day, else
   * the programme scheduled for it (a Planner event, or one named at Check-In), else the
   * person is asked for the programme's name. Nothing is guessed from another day.
   */
  import { serviceNear, takesAttendance, type Meeting } from '../../../shared/attendance';
  import { activitiesFor, programmeOn } from '../../../shared/activities';
  import type { FinanceData } from '../../lib/data/finance.svelte';

  let {
    data,
    date = $bindable(),
    service = $bindable(''),
    optional = false,
  }: {
    data: FinanceData;
    date: string;
    service: string;
    /** A gift may also be handed in outside any gathering. */
    optional?: boolean;
  } = $props();

  const NEW = '~new';
  const NONE = '~none';
  let picked = $state<string | null>(null);
  let typed = $state('');

  const meetings = $derived<Meeting[]>(data.meetings.filter(takesAttendance));
  // Programmes that day: scheduled ones, then any named on an entry already made for it.
  const programmes = $derived.by(() => {
    const names = [
      ...activitiesFor(data.activities, date).map((a) => a.name.slice(0, 60)),
      ...data.servicesOn(date).filter((n) => !data.meetings.some((m) => m.name === n)),
    ];
    return names.filter((n, i) => names.indexOf(n) === i);
  });
  const auto = $derived(programmeOn(meetings, data.activities, date) || programmes[0] || '');
  // A programme belongs to its own day; a meeting chosen by hand stays when the date changes.
  const kept = $derived(
    picked === NEW ||
      picked === NONE ||
      data.meetings.some((m) => m.name === picked) ||
      programmes.includes(picked ?? '')
      ? picked
      : null,
  );
  const choice = $derived(kept ?? (auto || NEW));
  $effect(() => {
    service = choice === NEW ? typed.trim().replace(/\s+/g, ' ') : choice === NONE ? '' : choice;
  });

  // A meeting that is not held on this date: offer what is, or the day it was last held.
  const chosen = $derived(data.meetings.find((m) => m.name === choice));
  const misplaced = $derived(!!chosen?.days.length && !chosen.days.includes(new Date(`${date}T12:00:00Z`).getUTCDay()));
  const last = $derived(
    choice === NEW && !auto
      ? serviceNear(meetings, date, -1)
      : misplaced && !auto && chosen
        ? serviceNear([chosen], date, -1)
        : null,
  );
  const long = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
  function useLast() {
    date = last!.date;
    picked = null;
  }
</script>

<label>
  Service or programme
  <select value={choice} onchange={(e) => (picked = e.currentTarget.value)}>
    {#if programmes.length}
      <optgroup label="Programmes that day">
        {#each programmes as p (p)}<option value={p}>{p}</option>{/each}
      </optgroup>
    {/if}
    <optgroup label="Meetings">
      {#each data.meetings as m (m.slug)}<option value={m.name}>{m.name}</option>{/each}
    </optgroup>
    <option value={NEW}>Another programme…</option>
    {#if optional}<option value={NONE}>Not given at a gathering</option>{/if}
  </select>
</label>
{#if choice === NEW}
  <label>
    Programme name
    <input bind:value={typed} required maxlength="60" autocomplete="off" placeholder="e.g. Brick piling" />
  </label>
{/if}
{#if misplaced && auto}
  <p role="note" data-testid="service-hint">
    There is no {choice} on {long(date)}: that day is the {auto}.
    <button type="button" class="btn small" onclick={() => (picked = null)}>Use {auto}</button>
  </p>
{:else if last}
  <p role="note" data-testid="service-hint">
    {choice === NEW
      ? `No service or programme is scheduled for ${long(date)}, so give its name. Or was it from the last service?`
      : `There is no ${choice} on ${long(date)}.`}
    <button type="button" class="btn small" onclick={useLast}>{last.meeting.name}, {long(last.date)}</button>
  </p>
{/if}

<style>
  p {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.75rem;
    margin: 0;
    padding: 0.45rem 0.7rem;
    border-radius: var(--radius);
    /* (From the look's own warning colour: readable in every look, light or dark.) */
    background: color-mix(in srgb, var(--c-wait) 18%, var(--c-surface));
    color: var(--c-text);
    font-size: var(--text-sm);
  }
</style>
