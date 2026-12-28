<script lang="ts">
  /**
   * How each person's jobs are going: everyone with a card still to do, their cards, and one
   * WhatsApp message asking "On track, or stuck?". Nothing is sent until the button is tapped.
   */
  import Empty from '../../lib/Empty.svelte';
  import { linked } from '../../lib/cardLink';
  import { churchDate } from '../../../shared/attendance';
  import { checkText, longDate, owners, waNumber } from '../../../shared/cards';
  import type { CardsData } from '../../lib/data/cards.svelte';
  import type { Entry, Nav } from './nav';

  let { data, entries, nav, onback }: { data: CardsData; entries: Entry[]; nav: Nav; onback: () => void } = $props();

  const today = churchDate(Date.now());
  const plans = $derived(entries.filter((e) => e.access.edit));
  let pick = $state('');
  const e = $derived(plans.find((x) => x.plan.id === pick) ?? plans[0]);
  const list = $derived(e ? owners(e.tree, today) : []);
  // Those in trouble first: stuck, then late, then the rest by name.
  const sorted = $derived(
    [...list].sort(
      (a, b) =>
        Number(b.jobs.some((j) => j.stuck)) - Number(a.jobs.some((j) => j.stuck)) ||
        Number(b.jobs.some((j) => j.late)) - Number(a.jobs.some((j) => j.late)) ||
        a.name.localeCompare(b.name),
    ),
  );
  let asked = $state<string[]>([]);
</script>

<button type="button" class="btn sm" onclick={onback}>← Back to planner</button>
<h2 class="lhead">Check on jobs{list.length ? `: ${list.length} ${list.length === 1 ? 'person' : 'people'}` : ''}</h2>
{#if plans.length > 1}
  <div class="actrow">
    <label for="chk-plan">Event or project</label>
    <select id="chk-plan" value={e?.plan.id} onchange={(ev) => (pick = ev.currentTarget.value)}>
      {#each plans as v (v.plan.id)}<option value={v.plan.id}>{v.plan.title}</option>{/each}
    </select>
  </div>
{/if}
{#if !e || !list.length}
  <Empty icon="check" title="Nobody has a card still to do" />
{:else}
  <p class="muted">
    One message to each person lists their jobs and asks “On track, or stuck?”. WhatsApp opens with it ready, for you to
    send. Once a week is plenty.
  </p>
  {#each sorted as o (o.key)}
    {@const n = waNumber(data.phoneFor(o.name, o.personId))}
    <div class="pbox" data-testid="check-person">
      <div class="phead">
        <span class="ttl">
          {o.name}
          {#each o.jobs as j (j.id)}
            <small>
              {j.title}{j.due ? ` · ${j.late ? 'was due' : 'due'} ${longDate(j.due)}` : ''}{j.stuck ? ' · stuck' : ''}
            </small>
          {/each}
        </span>
        <span class="pills">
          {#if o.jobs.some((j) => j.stuck)}<span class="pill bad">Stuck</span>
          {:else if o.jobs.some((j) => j.late)}<span class="pill bad">Overdue</span>
          {:else if asked.includes(o.key)}<span class="pill">Asked</span>{/if}
        </span>
      </div>
      <div class="actrow">
        {#if n}
          <a
            class="btn sm"
            href="https://wa.me/{n}?text={encodeURIComponent(
              linked(checkText(o, e.plan), e.plan.id, o.jobs.length === 1 ? o.jobs[0]!.id : null),
            )}"
            target="_blank"
            rel="noopener"
            aria-label="Ask {o.name} how it is going, on WhatsApp"
            onclick={() => (asked = [...asked, o.key])}
          >
            Ask on WhatsApp
          </a>
        {:else}<span class="pill">No phone number</span>{/if}
        <button type="button" class="btn sm" onclick={() => nav.who(o.name)}>Their cards ›</button>
      </div>
    </div>
  {/each}
{/if}
