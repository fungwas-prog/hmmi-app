<script lang="ts">
  /** Says so when the service chosen is not held on the date entered, and offers the one that is. */
  import { serviceFix, type Meeting } from '../../../shared/attendance';

  let {
    meetings,
    service,
    date,
    onuse,
  }: { meetings: Meeting[]; service: string; date: string; onuse: (s: string) => void } = $props();
  const fix = $derived(serviceFix(meetings, service, date));
  const day = $derived(
    new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }),
  );
</script>

{#if fix}
  <p role="note" data-testid="service-hint">
    There is no {service} on {day}: that day is the {fix}.
    <button type="button" class="btn small" onclick={() => onuse(fix)}>Use {fix}</button>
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
    background: #fdebd0;
    color: #6b3d00;
    font-size: var(--text-sm);
  }
</style>
