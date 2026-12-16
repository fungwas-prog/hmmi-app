<script lang="ts">
  /**
   * "For a project": a gift towards one of the church's projects, or a new one started
   * here (the Treasury may start projects; the Project lead or an Elder plans the rest).
   * The project sees the date, fund, amount and whether it is confirmed: never who gave.
   */
  import type { FinanceData } from '../../lib/data/finance.svelte';

  let { data, fund, today }: { data: FinanceData; fund: string; today: string } = $props();

  let choice = $state('');
  let title = $state('');
  let date = $state('');
  let lead = $state('');

  const open = $derived(data.projects.filter((p) => p.status !== 'done' && p.status !== 'cancelled'));
  const counts = $derived(
    data.people.reduce((m, p) => m.set(p.name, (m.get(p.name) ?? 0) + 1), new Map<string, number>()),
  );
  const label = (p: { id: string; name: string }) => ((counts.get(p.name) ?? 0) > 1 ? `${p.name} (${p.id})` : p.name);

  /** The project chosen (made first if it is new), null for none, or what is missing. */
  export async function resolve(): Promise<{ planId: string | null } | { error: string }> {
    if (choice !== 'new') return { planId: choice || null };
    if (!title.trim()) return { error: 'Give the new project a name' };
    if (!date) return { error: 'Choose the project’s target date' };
    const person = lead.trim() ? data.people.find((p) => label(p) === lead.trim()) : null;
    if (lead.trim() && !person) return { error: 'Choose the Project lead from the list, or leave it empty' };
    const planId = await data.newProject({
      title,
      date,
      fund,
      leadId: person?.id ?? null,
      leadName: person?.name ?? null,
    });
    // Later gifts in this sitting go to it too.
    choice = planId;
    title = '';
    date = '';
    lead = '';
    return { planId };
  }
</script>

<label class="stack">
  For a project (optional)
  <select bind:value={choice}>
    <option value="">— not for a project —</option>
    {#each open as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
    {#if choice && choice !== 'new' && !open.some((p) => p.id === choice)}
      <option value={choice}>{data.projectTitle(choice) ?? 'New project'}</option>
    {/if}
    <option value="new">+ A new project…</option>
  </select>
</label>
{#if choice === 'new'}
  <div class="grid new" data-testid="new-project">
    <label>Project name <input bind:value={title} maxlength="120" autocomplete="off" /></label>
    <label>Target date <input type="date" bind:value={date} min={today} /></label>
    <label>
      Project lead (optional)
      <input bind:value={lead} list="fin-leads" autocomplete="off" placeholder="Start typing a name…" />
    </label>
    <datalist id="fin-leads">
      {#each data.people as p (p.id)}<option value={label(p)}></option>{/each}
    </datalist>
    <p class="muted hint">
      The project shows the date, category, amount and whether each gift is confirmed: never who gave. Its lead plans
      the budget and asks the Treasury for money against it.
    </p>
  </div>
{/if}

<style>
  .new {
    padding: 0.6rem 0.75rem;
    border: 1px dashed var(--c-border);
    border-radius: var(--radius);
  }
  .hint {
    grid-column: 1 / -1;
    margin: 0;
    font-size: var(--text-sm);
  }
</style>
