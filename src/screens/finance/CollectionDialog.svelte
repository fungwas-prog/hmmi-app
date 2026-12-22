<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from '../../lib/Modal.svelte';
  import { METHODS, incomeFunds, kwacha, parseAmount, type Entry } from '../../../shared/finance';
  import type { FinanceData } from '../../lib/data/finance.svelte';
  import Double from './Double.svelte';
  import ServiceHint from './ServiceHint.svelte';
  import ProjectPick from './ProjectPick.svelte';
  import { recall, remember, serviceFor } from './remember';

  let {
    data,
    uid,
    today,
    onclose,
  }: { data: FinanceData; uid: string; today: string; onclose: (msg?: string) => void } = $props();

  const funds = $derived(incomeFunds(data.funds));
  // Starting values; the person changes them from here.
  let date = $state(untrack(() => today));
  // The service held on the date entered, until the person picks one.
  let picked = $state('');
  const service = $derived(picked || serviceFor(data.meetings, date));
  let fund = $state('General Offering');
  let amount = $state('');
  let method = $state('Cash');
  let reference = $state('');
  let countedBy = $state(recall().by ?? '');
  let verifiedBy = $state('');
  let note = $state('');
  let error = $state('');
  let busy = $state(false);
  let project: ProjectPick;
  // The same money already entered, and whether this person said it is different money.
  let found = $state<Entry | null>(null);
  let separate = false;
  let checked = false;
  let form: HTMLFormElement;
  function saveAnyway(different: boolean) {
    found = null;
    checked = true;
    separate = different;
    form.requestSubmit();
  }

  // Chosen from the roll, they may confirm the amount in the app (one name, one person).
  const onRollId = (name: string) => {
    const n = name.trim().toLowerCase();
    const hits = n ? data.people.filter((p) => p.name.trim().toLowerCase() === n) : [];
    return hits.length === 1 ? hits[0]!.id : null;
  };
  const unknown = $derived(data.ready ? [countedBy, verifiedBy].filter((n) => n.trim() && !onRollId(n)) : []);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    const amt = parseAmount(amount);
    if (amt === null) return void (error = 'Enter the amount in kwacha, e.g. 1250 or 1250.50');
    if (!countedBy.trim() || !verifiedBy.trim())
      return void (error = 'Two people count the offering: enter both names');
    if (countedBy.trim().toLowerCase() === verifiedBy.trim().toLowerCase())
      return void (error = 'The person who verifies should not be the one who counted');
    if (!checked) {
      found = data.sameAs(
        { kind: 'collection', date, fund, amount: amt, method, service, reference: reference.trim() },
        uid,
      );
      if (found) return;
    }
    checked = false;
    busy = true;
    // The names may still be arriving (Finance just opened): the two are matched to the roll.
    for (let i = 0; i < 50 && !data.ready && navigator.onLine; i++) await new Promise((r) => setTimeout(r, 100));
    const proj = await project.resolve();
    if ('error' in proj) {
      busy = false;
      return void (error = proj.error);
    }
    remember({ by: countedBy.trim() });
    const id = await data.addCollection({
      date,
      fund,
      amount: amt,
      method,
      reference,
      service,
      note,
      countedBy,
      verifiedBy,
      countedById: onRollId(countedBy),
      verifiedById: onRollId(verifiedBy),
      planId: proj.planId,
      separate,
    });
    onclose(`Collection ${id} saved · ${kwacha(amt)}. Someone else now confirms it.`);
  }
</script>

<Modal title="New collection (counted offering)" onclose={() => onclose()}>
  <form class="form" onsubmit={save} bind:this={form} oninput={() => (found = null)}>
    <div class="grid">
      <label>
        Service
        <select value={service} onchange={(e) => (picked = e.currentTarget.value)}>
          {#each data.meetings as m (m.slug)}<option>{m.name}</option>{/each}
        </select>
      </label>
      <label>Date <input type="date" bind:value={date} max={today} required /></label>
      <ServiceHint meetings={data.meetings} {service} {date} onuse={(x) => (picked = x)} />
      <label>
        Category
        <select bind:value={fund}>
          {#each funds as f (f)}<option>{f}</option>{/each}
        </select>
      </label>
      <label>Amount (K) <input bind:value={amount} inputmode="decimal" autocomplete="off" placeholder="0.00" /></label>
      <label>
        Method
        <select bind:value={method}>
          {#each METHODS as m (m)}<option>{m}</option>{/each}
        </select>
      </label>
      <label>Reference (bank / mobile money) <input bind:value={reference} autocomplete="off" maxlength="60" /></label>
      <label>Counted by <input bind:value={countedBy} list="fin-counters" autocomplete="off" maxlength="80" /></label>
      <label>Verified by <input bind:value={verifiedBy} list="fin-counters" autocomplete="off" maxlength="80" /></label>
      <datalist id="fin-counters">
        {#each data.people as p (p.id)}<option value={p.name}></option>{/each}
      </datalist>
    </div>
    <ProjectPick bind:this={project} {data} {fund} {today} />
    <label class="stack">Notes <input bind:value={note} autocomplete="off" maxlength="500" /></label>
    <p class="hint">
      Two people should count cash together, and both names go on the collection. Choose them from the list: either may
      then confirm the amount in the app, unless they recorded it.
    </p>
    {#if unknown.length}
      <p class="hint" data-testid="not-on-roll">
        Not found on the roll as one person: {unknown.join(', ')}. They will not be able to confirm it in the app.
      </p>
    {/if}
    {#if found}<Double
        {data}
        {uid}
        {found}
        onapproved={(m) => onclose(m)}
        onsave={saveAnyway}
        ondrop={() => onclose()}
      />{/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" class="btn" onclick={() => onclose()}>Cancel</button>
      <button class="btn btn-primary" disabled={busy}>Save collection</button>
    </div>
  </form>
</Modal>

<style>
  .hint {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .error {
    color: var(--c-bad);
  }
</style>
