<script lang="ts">
  /** One card in the tree, and the cards inside it when it is open. */
  import Self from './CardRow.svelte';
  import AddCard from './AddCard.svelte';
  import Pills from './Pills.svelte';
  import { CARD_TYPES, facts, named, waNumber, type Tree, type CardType } from '../../../shared/cards';
  import type { PlanDoc } from '../../../shared/planner';
  import type { Access, CardsData } from '../../lib/data/cards.svelte';
  import type { Nav } from './nav';

  let {
    data,
    plan,
    tree,
    access,
    id,
    nav,
  }: { data: CardsData; plan: PlanDoc; tree: Tree; access: Access; id: string; nav: Nav } = $props();

  const c = $derived(tree.byId.get(id)!);
  const ks = $derived(tree.kids(id));
  const key = $derived(`${plan.id}/${id}`);
  const isOpen = $derived(nav.isOpen(key));
  const lead = $derived(c.type === 'program' ? (named(c)[0]?.name ?? '') : '');
  const r = $derived(tree.roll(id));
  const sub = $derived(`${CARD_TYPES[c.type].label}${ks.length ? ` · ${r.done}/${r.total} done` : ''}`);
  const fx = $derived(facts(c, tree, !!lead));
  const perm = $derived(tree.perm(id));
  const mine = $derived(c.people.some((p) => p.personId === data.me));
  const full = $derived(access.edit || c.editIds.includes(data.me));
  const canTick = $derived(full || (access.limited ? perm.edit : mine) || (access.program && c.type === 'program'));
  const phone = $derived(waNumber(String(c.d.phone ?? '') || data.phoneOf((c.d.personId as string) ?? null)));

  function tick() {
    void data.save(plan, c, { ...c, done: !c.done }, `${plan.title}: ${c.title} ${c.done ? 'not done' : 'done'}`);
  }
  function add(title: string, type: CardType, personId: string | null) {
    void data.add(plan, id, title, type, personId ? { d: { personId } } : {});
    if (!isOpen) nav.toggle(key);
  }
</script>

{#if !perm.see}
  <!-- On the way to one's own cards: its name only. -->
  <div class="pc" data-testid="card-outline">
    <div class="row">
      <button type="button" class="tog" aria-expanded={isOpen} onclick={() => nav.toggle(key)}>
        <span class="chev"></span>
        <span class="ttl"><span class="tt">{c.title}</span><small>You only see your own cards here</small></span>
      </button>
    </div>
    {#if isOpen}
      <div class="kids">
        {#each ks as k (k)}
          <Self {data} {plan} {tree} {access} id={k} {nav} />
        {/each}
      </div>
    {/if}
  </div>
{:else}
  <div class="pc" class:isdone={c.done} data-testid="card">
    <div class="row">
      {#if !ks.length}
        <button
          type="button"
          class="tick"
          aria-pressed={c.done}
          aria-label="{c.done ? 'Mark not done' : 'Mark done'}: {c.title}"
          disabled={!canTick}
          onclick={tick}
        >
          ✓
        </button>
      {/if}
      <button type="button" class="tog" aria-expanded={isOpen} onclick={() => nav.toggle(key)}>
        <span class="chev"></span>
        <span class="ttl">
          <span class="tline">
            <span class="tt">{c.title}</span>{#if lead}<span class="who" title={lead}>{lead}</span>{/if}
          </span>
          <small>{sub}</small>
          {#if fx.length}<small>{fx.join(' · ')}</small>{/if}
        </span>
      </button>
      <div class="pills">
        <Pills {tree} card={c} onblockers={() => nav.blockers(plan.id, id)} />
        {#if phone}
          <a class="pill" href="tel:+{phone}">Call</a>
          <a class="pill" href="https://wa.me/{phone}" target="_blank" rel="noopener">WhatsApp</a>
        {/if}
        <button
          type="button"
          class="btn sm"
          aria-label="Details for {c.title}"
          onclick={() => nav.details(plan.id, id)}
        >
          Details
        </button>
      </div>
    </div>
    {#if isOpen}
      <div class="kids">
        {#each ks as k (k)}
          <Self {data} {plan} {tree} {access} id={k} {nav} />
        {/each}
        {#if full}
          <AddCard
            key={key.replace('/', '-')}
            defType={c.type === 'program' ? 'program' : c.type === 'person' ? 'person' : 'general'}
            roll={data.roll}
            onadd={add}
          />
        {/if}
      </div>
    {/if}
  </div>
{/if}
