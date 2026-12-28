<script lang="ts">
  /**
   * Who is coming: everyone asked to be there on an event's cards, one line each with all
   * their jobs. Those with the app are told there; the rest get one WhatsApp message. An
   * answer given here goes on every card of theirs.
   */
  import Empty from '../../lib/Empty.svelte';
  import { linked } from '../../lib/cardLink';
  import { churchDate } from '../../../shared/attendance';
  import { askText, asks, normName, waNumber, type Ask, type Card } from '../../../shared/cards';
  import { isActivePlan } from '../../../shared/planner';
  import { askComing, type Asked } from '../../lib/ask';
  import type { CardsData } from '../../lib/data/cards.svelte';
  import type { Entry, Nav } from './nav';

  let { data, entries, nav, onback }: { data: CardsData; entries: Entry[]; nav: Nav; onback: () => void } = $props();

  const today = churchDate(Date.now());
  const events = $derived(
    entries
      .filter((e) => e.access.edit && isActivePlan(e.plan, today))
      .map((e) => ({ e, people: asks(e.tree) }))
      .filter((x) => x.people.length),
  );
  let pick = $state('');
  const x = $derived(events.find((v) => v.e.plan.id === pick) ?? events[0]);
  const waiting = $derived(x?.people.filter((a) => a.open) ?? []);
  const answered = $derived(x?.people.filter((a) => !a.open) ?? []);

  // Who has the app (asked of the server, for each event once).
  let known = $state<Record<string, Asked>>({});
  let asking = $state(false);
  let msg = $state('');
  const ids = (list: Ask[]) => list.flatMap((a) => (a.personId ? [a.personId] : []));
  $effect(() => {
    const id = x?.e.plan.id;
    if (!id || id in known) return;
    known[id] = { app: [], told: [], notYet: [] };
    void askComing(id, ids(x.people), false).then((r) => r && (known[id] = r));
  });
  const k = $derived(x ? known[x.e.plan.id] : undefined);
  const inApp = $derived(waiting.filter((a) => a.personId && k?.app.includes(a.personId) && a.personId !== data.me));

  async function askInApp() {
    const { plan, access } = x!.e;
    const people = ids(inApp).filter((id) => access.team || id in plan.members);
    asking = true;
    msg = '';
    // They answer on their own cards: whoever keeps the team lets them in to see those.
    if (access.team) await data.letSee(plan, people);
    const r = await askComing(plan.id, people, true);
    asking = false;
    if (!r) return void (msg = 'Could not ask just now. Check your internet connection and try again.');
    known[plan.id] = r;
    const no = people.length - r.told.length;
    msg = [
      r.told.length ? `${r.told.length} told on their phone.` : '',
      no ? `${no} ${no === 1 ? 'has' : 'have'} notifications off: use WhatsApp for them.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** One answer, on every card that asks this person. */
  function answer(a: Ask, v: string) {
    const plan = x!.e.plan;
    for (const j of a.jobs) {
      if (j.said === null || j.said === v || (v === 'Awaiting reply' && j.said)) continue;
      const c = data.treeFor(plan).byId.get(j.id);
      if (!c) continue;
      const after: Card = { ...c, d: { ...c.d }, people: c.people.map((p) => ({ ...p })) };
      const p = after.people.find((q) =>
        q.personId ? q.personId === a.personId : normName(q.name) === normName(a.name),
      );
      if (p) p.confirmed = v;
      else if (!after.people.length) after.d.confirmed = v;
      void data.save(plan, c, after);
    }
  }
  const saidAll = (a: Ask, v: string) => a.jobs.every((j) => j.said === null || j.said === v);
</script>

<button type="button" class="btn sm" onclick={onback}>← Back to planner</button>
<h2 class="lhead">
  {x
    ? waiting.length
      ? `Who is coming: ${waiting.length} to answer`
      : 'Who is coming: everyone has answered'
    : 'Who is coming'}
</h2>
{#if events.length > 1}
  <div class="actrow">
    <label for="ask-event">Event</label>
    <select id="ask-event" value={x?.e.plan.id} onchange={(ev) => (pick = ev.currentTarget.value)}>
      {#each events as v (v.e.plan.id)}<option value={v.e.plan.id}>{v.e.plan.title}</option>{/each}
    </select>
  </div>
{/if}

{#snippet person(a: Ask)}
  {@const phone = data.phoneFor(a.name, a.personId)}
  {@const n = waNumber(phone)}
  {@const asked = a.jobs.some((j) => j.said === 'Awaiting reply')}
  <div class="pbox" data-testid="ask-person">
    <div class="phead">
      <span class="ttl">
        <button type="button" class="nm" onclick={() => nav.who(a.name)}>{a.name}</button>
        {#each a.jobs as j (j.id)}<small>{j.text}</small>{/each}
      </span>
      <span class="pills">
        {#if saidAll(a, 'Yes')}<span class="pill ok">Coming</span>
        {:else if saidAll(a, 'No')}<span class="pill bad">Can’t come</span>
        {:else if a.personId && k?.told.includes(a.personId)}<span class="pill">Told in the app</span>
        {:else if asked}<span class="pill warn">Asked, waiting</span>{/if}
      </span>
    </div>
    <div class="actrow">
      {#if a.open}
        {#if n}
          <a
            class="btn sm"
            href="https://wa.me/{n}?text={encodeURIComponent(linked(askText(a, x!.e.plan), x!.e.plan.id))}"
            target="_blank"
            rel="noopener"
            aria-label="Ask {a.name} on WhatsApp"
            onclick={() => answer(a, 'Awaiting reply')}
          >
            {asked ? 'WhatsApp again' : 'Ask on WhatsApp'}
          </a>
        {:else}<span class="pill">No phone number</span>{/if}
      {/if}
      <span class="seg" role="group" aria-label="Is {a.name} coming?">
        <button type="button" class="btn sm" aria-pressed={saidAll(a, 'Yes')} onclick={() => answer(a, 'Yes')}>
          Said yes
        </button>
        <button type="button" class="btn sm" aria-pressed={saidAll(a, 'No')} onclick={() => answer(a, 'No')}>
          Said no
        </button>
      </span>
    </div>
  </div>
{/snippet}

{#if !x}
  <Empty icon="team" title="Nobody to ask yet"><p>Nobody is on a card that asks whether they are coming.</p></Empty>
{:else}
  {#if inApp.length}
    <div class="actbox">
      <div class="phead">
        <span class="ttl">
          {inApp.length === 1 ? `${inApp[0]!.name} has the app` : `${inApp.length} of them have the app`}
          <small>They are told on their phone, and answer on their own cards (the only ones they see).</small>
        </span>
        <button type="button" class="btn btn-primary sm" disabled={asking} onclick={askInApp}>
          {asking ? 'Asking…' : 'Ask in the app'}
        </button>
      </div>
    </div>
  {/if}
  {#if msg}<div class="hint" role="status">{msg}</div>{/if}
  {#each waiting as a (a.key)}{@render person(a)}{/each}
  {#if answered.length}
    <h3 class="lhead">Answered: {answered.length}</h3>
    {#each answered as a (a.key)}{@render person(a)}{/each}
  {/if}
{/if}

<style>
  .nm {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    font-weight: 600;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
</style>
