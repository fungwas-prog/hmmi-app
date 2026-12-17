<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import { untrack } from 'svelte';
  import Modal from '../../lib/Modal.svelte';
  import { METHODS, incomeFunds, kwacha, parseAmount, receiptText, type Entry } from '../../../shared/finance';
  import type { FinanceData } from '../../lib/data/finance.svelte';
  import ProjectPick from './ProjectPick.svelte';
  import { recall, remember, serviceFor } from './remember';
  import { whatsApp } from '../../../shared/messages';

  let { data, today, onclose }: { data: FinanceData; today: string; onclose: () => void } = $props();

  const saved = recall();
  const funds = $derived(incomeFunds(data.funds));
  // Starting values; the person changes them from here.
  const start = untrack(() => ({ today, service: serviceFor(data.meetings, today) }));
  let date = $state(start.today);
  let fund = $state(saved.fund ?? 'Tithes');
  let asFamily = $state((saved.familyFunds ?? []).includes(saved.fund ?? 'Tithes'));
  let familyId = $state('');
  let who = $state('');
  let amount = $state('');
  let method = $state(saved.method ?? 'Cash');
  let reference = $state('');
  let service = $state(start.service);
  let note = $state('');
  let pledgeId = $state('');
  const openPledges = $derived(data.pledges.filter((p) => p.status === 'open'));
  let error = $state('');
  let busy = $state(false);
  let project: ProjectPick;
  let last = $state<{ id: string; who: string; amount: number; link: string | null } | null>(null);
  let whoInput: HTMLInputElement;

  // Names as listed: a name shared by two people gets the record number.
  const counts = $derived(
    data.people.reduce((m, p) => m.set(p.name, (m.get(p.name) ?? 0) + 1), new Map<string, number>()),
  );
  const label = (p: { id: string; name: string }) => ((counts.get(p.name) ?? 0) > 1 ? `${p.name} (${p.id})` : p.name);
  const person = $derived(data.people.find((p) => label(p) === who.trim()) ?? null);
  const families = $derived([...data.families].sort((a, b) => a[1].localeCompare(b[1])));

  // Picking a member of a family fills in the family.
  $effect(() => {
    if (asFamily && person?.familyId && !familyId) familyId = person.familyId;
  });

  function changeFund() {
    asFamily = (recall().familyFunds ?? []).includes(fund);
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    const amt = parseAmount(amount);
    if (asFamily && !familyId) return void (error = 'Choose the family');
    if (!asFamily && !who.trim()) return void (error = 'Enter who gave');
    if (amt === null) return void (error = 'Enter the amount in kwacha, e.g. 150 or 150.50');
    busy = true;
    const proj = await project.resolve();
    if ('error' in proj) {
      busy = false;
      return void (error = proj.error);
    }
    const others = (recall().familyFunds ?? []).filter((f) => f !== fund);
    remember({ fund, method, familyFunds: asFamily ? [...others, fund] : others });
    const id = await data.addReceipt({
      date,
      fund,
      amount: amt,
      method,
      reference,
      service,
      note,
      personId: person?.id ?? null,
      // A visitor's name as typed; for a member, the name is kept with the record too.
      giverName: person ? person.name : who.trim(),
      familyId: asFamily ? familyId : null,
      asFamily,
      planId: proj.planId,
      pledgeId: pledgeId || null,
    });
    const shown = asFamily ? (data.familyName(familyId) ?? 'Family') : (person?.name ?? who.trim());
    const phone =
      person?.phone ?? (asFamily ? data.people.find((p) => p.familyId === familyId && p.phone)?.phone : null);
    const entry = { id, date, fund, amount: amt, method, reference: reference.trim() || null, asFamily } as Entry;
    last = { id, who: shown, amount: amt, link: whatsApp(phone ?? null, receiptText(entry, shown)) };
    // Ready for the next person.
    who = '';
    amount = '';
    reference = '';
    note = '';
    familyId = '';
    pledgeId = '';
    busy = false;
    whoInput?.focus();
  }
</script>

<Modal title="New receipt" {onclose}>
  <form class="form" onsubmit={save}>
    {#if last}
      <p class="saved" role="status">
        Receipt <b>{last.id}</b> for {last.who} saved · {kwacha(last.amount)}. Write the number on the envelope.
        {#if last.link}<a href={last.link} target="_blank" rel="noopener">
            <Icon name="chat" size={18} /> Send on WhatsApp
          </a>{/if}
      </p>
    {/if}
    <label class="stack first">
      Category
      <select bind:value={fund} onchange={changeFund}>
        {#each funds as f (f)}<option>{f}</option>{/each}
      </select>
    </label>
    <div class="chips" role="radiogroup" aria-label="Given by">
      <label class:on={!asFamily}>
        <input type="radio" bind:group={asFamily} value={false} />
        <Icon name="account" size={18} /> One person
      </label>
      <label class:on={asFamily}>
        <input type="radio" bind:group={asFamily} value={true} />
        <Icon name="team" size={18} /> Whole family
      </label>
    </div>
    <div class="grid">
      {#if asFamily}
        <label>
          Family
          <select bind:value={familyId}>
            <option value="">— choose the family —</option>
            {#each families as [id, name] (id)}<option value={id}>{name}</option>{/each}
          </select>
        </label>
      {/if}
      <label>
        {asFamily ? 'Brought by (optional)' : "Giver (a member, or type a visitor's name)"}
        <input
          bind:this={whoInput}
          bind:value={who}
          list="fin-givers"
          autocomplete="off"
          placeholder="Start typing a name…"
        />
      </label>
      <datalist id="fin-givers">
        {#each data.people as p (p.id)}<option value={label(p)}></option>{/each}
      </datalist>
      <label>Amount (K) <input bind:value={amount} inputmode="decimal" autocomplete="off" placeholder="0.00" /></label>
      <label>
        Method
        <select bind:value={method}>
          {#each METHODS as m (m)}<option>{m}</option>{/each}
        </select>
      </label>
      <label>Reference (mobile money / bank) <input bind:value={reference} autocomplete="off" maxlength="60" /></label>
      <label>
        Service
        <select bind:value={service}>
          {#each data.meetings as m (m.slug)}<option>{m.name}</option>{/each}
        </select>
      </label>
      <label>Date <input type="date" bind:value={date} max={today} required /></label>
    </div>
    <ProjectPick bind:this={project} {data} {fund} {today} />
    {#if openPledges.length}
      <label class="stack">
        Towards a pledge (optional)
        <select bind:value={pledgeId} data-testid="receipt-pledge">
          <option value="">—</option>
          {#each openPledges as p (p.id)}<option value={p.id}>
              {p.giverName} · {kwacha(p.amount)} · {p.fund}
            </option>{/each}
        </select>
      </label>
    {/if}
    <label class="stack">Notes <input bind:value={note} autocomplete="off" maxlength="500" /></label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" class="btn" onclick={onclose}>Done</button>
      <button class="btn btn-primary" disabled={busy || !data.ready}>
        {data.ready ? 'Save receipt' : 'Loading names…'}
      </button>
    </div>
  </form>
</Modal>

<style>
  .saved {
    padding: 0.6rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-ok-bg);
    margin: 0 0 0.75rem;
  }
  .saved a {
    display: inline-block;
    margin-top: 0.25rem;
    font-weight: 600;
  }
  .first {
    margin: 0 0 0.25rem;
  }
  .error {
    color: var(--c-bad);
  }
</style>
