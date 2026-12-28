<script lang="ts">
  /**
   * The programme typed (or pasted) as lines, the way it is written on paper, and added in one
   * go: one item a line, with its times and who leads it. What will be added is shown first.
   */
  import { normName, parseProgramme, typedTimes, type Card, type CardPerson } from '../../../shared/cards';
  import type { CardsData } from '../../lib/data/cards.svelte';
  import type { Entry } from './nav';

  let { data, e, onadded }: { data: CardsData; e: Entry; onadded?: (n: number) => void } = $props();

  const EXAMPLE =
    '19:00 - 20:00 Opening remarks - Br. Phiri\nPraise and worship until 20:30 - Ruth, Prudence\nFirst speaker (40 min) - Elder Banda\nTestimonies';
  let text = $state('');
  let busy = $state(false);
  let said = $state('');
  const items = $derived(parseProgramme(text));

  // The items go where the event's programme is kept ("Order of service"), after what is there.
  const home = $derived(e.tree.cards.find((c) => c.role === 'programme') ?? null);
  const there = $derived(
    e.tree
      .kids(home?.id ?? '')
      .map((k) => e.tree.byId.get(k)!)
      .filter((c) => c.type === 'program'),
  );
  // Times as they will show: the first new item follows the last one already there.
  const times = $derived.by(() => {
    const last = there.at(-1);
    const from = last ? e.tree.times(last).end : (e.plan.startTime ?? '');
    return typedTimes(items, { start: from || null, end: e.plan.endTime ?? null });
  });

  // A typed name is a person on the roll when it is their name, or the only name it fits.
  const byName = $derived.by(() => {
    const all = [...data.roll].map(([id, p]) => ({ id, name: p.name, words: normName(p.name).split(' ') }));
    return (typed: string): { personId: string | null; name: string } => {
      const n = normName(typed);
      if (!n) return { personId: null, name: typed };
      const same = all.filter((p) => normName(p.name) === n);
      if (same.length === 1) return { personId: same[0]!.id, name: same[0]!.name };
      const words = n.split(' ');
      const fits = all.filter((p) => words.every((w) => p.words.includes(w)));
      return fits.length === 1 ? { personId: fits[0]!.id, name: fits[0]!.name } : { personId: null, name: typed };
    };
  });
  const who = $derived(items.map((it) => it.names.map((n) => byName(n))));

  // (Until the event's cards have arrived, where its programme is kept is not known.)
  const ready = $derived(!!data.loaded[e.plan.id]);
  async function add() {
    if (!items.length || busy || !ready) return;
    busy = true;
    said = '';
    const sibs = e.tree.kids(home?.id ?? '');
    let order = sibs.length ? (e.tree.byId.get(sibs.at(-1)!)!.order || 0) + 10 : 10;
    const n = items.length;
    try {
      for (const [i, it] of items.entries()) {
        const people: CardPerson[] = who[i]!.map((p) => ({
          id: crypto.randomUUID().slice(0, 8),
          personId: p.personId,
          name: p.name,
          confirmed: '',
          needsT: false,
          tAmt: null,
        }));
        const d: Card['d'] = {};
        if (it.end) d.end = it.end;
        if (it.mins) d.mins = it.mins;
        await data.add(e.plan, home?.id ?? null, it.title, 'program', { time: it.start || null, d, people, order });
        order += 10;
      }
      text = '';
      said = `${n} ${n === 1 ? 'item' : 'items'} added to the programme.`;
      onadded?.(n);
    } catch {
      said = 'Some items could not be added. Check the programme below, and add what is missing.';
    } finally {
      busy = false;
    }
  }
</script>

<div class="wp">
  <label for="wp-text">Type or paste the programme, one item on each line</label>
  <textarea id="wp-text" rows="7" bind:value={text} placeholder={EXAMPLE}></textarea>
  <p class="muted">
    On each line: the times if you know them (“19:00 - 20:00”, or just “until 20:30”, or “(40 min)”), then the item,
    then “ - ” and who leads it. An item with no start time begins when the one before it ends. Everything can be
    changed afterwards.
  </p>
  {#if items.length}
    <table class="wp-table" aria-label="What will be added">
      <thead>
        <tr><th scope="col">Time</th><th scope="col">Item</th><th scope="col">Who</th></tr>
      </thead>
      <tbody>
        {#each items as it, i (i)}
          {@const t = times[i]!}
          <tr data-testid="wp-row">
            <td class="t">
              {t.start || '?'}{t.end ? ` – ${t.end}` : ''}{#if !t.start || !t.end}<small> to set</small>{/if}
            </td>
            <td>{it.title}</td>
            <td>
              {#each who[i]! as p, j (j)}
                <span
                  class="pill"
                  class:ok={!!p.personId}
                  title={p.personId ? 'On the church roll' : 'Not found on the roll: kept as typed'}
                >
                  {p.name}{p.personId ? ' ✓' : ''}
                </span>
              {:else}<span class="muted">—</span>{/each}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <p class="muted">
      ✓ is a person on the church roll (they see it in “My jobs”). A name without ✓ is kept as typed: check its
      spelling, or leave it for a guest.
    </p>
    <button type="button" class="btn btn-primary" disabled={busy || !ready} onclick={add}>
      {!ready
        ? 'Opening the event…'
        : busy
          ? 'Adding…'
          : `Add ${items.length} ${items.length === 1 ? 'item' : 'items'} to the programme`}
    </button>
  {/if}
  {#if said}<div class="hint ok" role="status">{said}</div>{/if}
</div>

<style>
  .wp label {
    display: block;
    font-weight: 600;
    margin-bottom: 0.3rem;
  }
  .wp textarea {
    width: 100%;
    font: inherit;
    line-height: 1.5;
  }
  .wp-table {
    width: 100%;
    border-collapse: collapse;
    margin: 0.5rem 0;
    font-size: var(--text-sm);
  }
  .wp-table th,
  .wp-table td {
    text-align: left;
    vertical-align: top;
    padding: 0.35rem 0.4rem;
    border-bottom: 1px solid var(--c-border);
    overflow-wrap: anywhere;
  }
  .wp-table .t {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .wp-table small {
    color: var(--c-muted);
  }
  .wp-table .pill {
    margin: 0 0.2rem 0.2rem 0;
  }
</style>
