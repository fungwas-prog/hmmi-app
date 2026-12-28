<script lang="ts">
  /** An event's or project's money on one page: each part's cost, what is paid and what is left. */
  import Empty from '../../lib/Empty.svelte';
  import { kwachaShort } from '../../../shared/cards';
  import type { Entry, Nav } from './nav';

  let { entries, nav, onback }: { entries: Entry[]; nav: Nav; onback: () => void } = $props();

  const plans = $derived(entries.filter((e) => e.access.money && e.tree.total().cost > 0));
  let pick = $state('');
  const e = $derived(plans.find((x) => x.plan.id === pick) ?? plans[0]);
  const rows = $derived(
    e
      ? e.tree
          .kids('')
          .map((k) => ({ c: e.tree.byId.get(k)!, r: e.tree.roll(k) }))
          .filter((x) => x.r.cost > 0 || x.r.paid > 0)
      : [],
  );
  const t = $derived(e?.tree.total());
  const pct = (paid: number, cost: number) => (cost > 0 ? Math.min(100, Math.round((paid / cost) * 100)) : 0);
</script>

<button type="button" class="btn sm" onclick={onback}>← Back to planner</button>
<h2 class="lhead">Budget{e ? `: ${e.plan.title}` : ''}</h2>
{#if plans.length > 1}
  <div class="actrow">
    <label for="bud-plan">Event or project</label>
    <select id="bud-plan" value={e?.plan.id} onchange={(ev) => (pick = ev.currentTarget.value)}>
      {#each plans as v (v.plan.id)}<option value={v.plan.id}>{v.plan.title}</option>{/each}
    </select>
  </div>
{/if}
{#if !e || !t}
  <Empty icon="cash" title="No card has a cost yet" />
{:else}
  <div class="sum" data-testid="budget-total">
    <div><span>Planned</span><b>{kwachaShort(t.cost)}</b></div>
    <div><span>Paid</span><b>{kwachaShort(t.paid)}</b></div>
    <div><span>Still to pay</span><b>{kwachaShort(t.bal)}</b></div>
  </div>
  <div class="scroll">
    <table class="bud" data-testid="budget">
      <thead>
        <tr><th>Part</th><th>Planned</th><th>Paid</th><th>Still to pay</th></tr>
      </thead>
      <tbody>
        {#each rows as x (x.c.id)}
          <tr>
            <th scope="row">
              <button type="button" class="nm" onclick={() => nav.details(e.plan.id, x.c.id)}>{x.c.title}</button>
              <span class="bar" aria-hidden="true"><span style="width:{pct(x.r.paid, x.r.cost)}%"></span></span>
            </th>
            <td>{kwachaShort(x.r.cost)}</td>
            <td>{kwachaShort(x.r.paid)}</td>
            <td class:owed={x.r.bal > 0}>{kwachaShort(x.r.bal)}</td>
          </tr>
        {/each}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Total</th><td>{kwachaShort(t.cost)}</td><td>{kwachaShort(t.paid)}</td><td>
            {kwachaShort(t.bal)}
          </td>
        </tr>
      </tfoot>
    </table>
  </div>
  <p class="muted">
    Planned is the cost on the cards. Paid is what has been recorded as paid on them. Tap a part to open it.
  </p>
{/if}

<style>
  .scroll {
    overflow-x: auto;
    margin-top: 0.6rem;
  }
  .bud {
    width: 100%;
    border-collapse: collapse;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .bud th,
  .bud td {
    padding: 0.55rem 0.6rem;
    border-bottom: 1px solid var(--c-border);
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .bud th:first-child {
    text-align: left;
    white-space: normal;
    font-weight: 600;
  }
  .bud thead th {
    font-size: var(--text-sm);
    color: var(--c-muted);
    font-weight: 600;
  }
  .bud tfoot th,
  .bud tfoot td {
    font-weight: 700;
    border-bottom: 0;
  }
  .owed {
    color: var(--c-bad);
    font-weight: 600;
  }
  .nm {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    font-weight: 600;
    color: var(--c-brand);
    text-align: left;
    cursor: pointer;
  }
  .bar {
    display: block;
    height: 5px;
    margin-top: 0.3rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--c-muted) 18%, var(--c-surface));
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--c-ok);
  }
</style>
