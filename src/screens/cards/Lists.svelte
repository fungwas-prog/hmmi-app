<script lang="ts">
  /** Lists across the planner: what to sort out (job by job, answered here), who needs transport, dates coming up, one person's cards. */
  import Empty from '../../lib/Empty.svelte';
  import { linked } from '../../lib/cardLink';
  import Pills from './Pills.svelte';
  import Quick from './Quick.svelte';
  import {
    CARD_TYPES,
    JOBS,
    bucketOf,
    jobOf,
    liveDates,
    firstName,
    hasPeople,
    kwachaShort,
    longDate,
    named,
    namesOn,
    normName,
    nudgeText,
    transportOf,
    waNumber,
    type Card,
    type Job,
  } from '../../../shared/cards';
  import { addDays, churchDate } from '../../../shared/attendance';
  import type { CardsData } from '../../lib/data/cards.svelte';
  import type { Entry, Nav } from './nav';

  let {
    data,
    entries,
    kind,
    scope = null,
    who = '',
    nav,
    onback,
  }: {
    data: CardsData;
    entries: Entry[];
    kind: 'blockers' | 'transport' | 'reminders' | 'who';
    scope?: { planId: string; cardId: string | null } | null;
    who?: string;
    nav: Nav;
    onback: () => void;
  } = $props();

  type Row = { e: Entry; c: Card };
  const all = $derived(
    entries.flatMap((e) =>
      (scope && scope.planId !== e.plan.id
        ? []
        : scope?.cardId
          ? [scope.cardId, ...e.tree.walk(scope.cardId)]
          : e.tree.walk()
      )
        .map((id) => e.tree.byId.get(id))
        .filter((c): c is Card => !!c && e.tree.perm(c.id).see)
        .map((c) => ({ e, c })),
    ),
  );
  const inPlan = (r: Row) =>
    r.e.tree
      .path(r.c.id)
      .map((p) => p.title)
      .join(' › ');
  const where = (r: Row) => [r.e.plan.title, ...r.e.tree.path(r.c.id).map((p) => p.title)].join(' › ');

  // To sort out: one job at a time (the first with anything in it, until another is chosen).
  let chosen = $state<Job | ''>('');
  const blocked = $derived(all.map((r) => ({ ...r, bl: r.e.tree.blockers(r.c) })).filter((r) => r.bl.length));
  const jobs = $derived(
    JOBS.map((j) => ({ ...j, rows: blocked.filter((r) => r.bl.some((b) => jobOf(b) === j.key)) })).filter(
      (j) => j.rows.length,
    ),
  );
  const job = $derived(jobs.find((j) => j.key === chosen) ?? jobs[0]);
  // A card answered here stays in view until one leaves the page: there may be more to add
  // to it (a second person), and it should not vanish from under the finger.
  let stay = $state<{ key: string; job: Job }[]>([]);
  $effect(() => {
    if (!job) return;
    const fresh = job.rows
      .map((r) => r.e.plan.id + r.c.id)
      .filter((key) => !stay.some((s) => s.key === key && s.job === job.key));
    if (fresh.length) stay = [...stay, ...fresh.map((key) => ({ key, job: job.key }))];
  });
  const shownJob = $derived(job?.key ?? stay.at(-1)?.job);
  const rows = $derived(
    all
      .filter((r) => stay.some((s) => s.job === shownJob && s.key === r.e.plan.id + r.c.id) && !r.c.done)
      .map((r) => ({ ...r, sorted: !(job?.rows ?? []).some((x) => x.c.id === r.c.id && x.e.plan.id === r.e.plan.id) })),
  );
  const scopeName = $derived.by(() => {
    if (!scope) return '';
    const e = entries.find((x) => x.plan.id === scope.planId);
    return scope.cardId ? (e?.tree.byId.get(scope.cardId)?.title ?? '') : (e?.plan.title ?? '');
  });

  // Transport
  const moving = $derived(
    all.map((r) => ({ ...r, t: transportOf(r.c, r.e.tree.moneyOn(r.c.id)) })).filter((r) => r.t.needed),
  );
  const moveTotal = $derived(moving.reduce((a, r) => a + r.t.amount, 0));

  // Reminders
  const today = churchDate(Date.now());
  const weekOn = addDays(today, 7);
  const dates = $derived(
    all
      .flatMap((r) => liveDates(r.c, r.e.tree).map((x) => ({ ...r, x, bucket: bucketOf(x.date, today, weekOn) })))
      .sort((a, b) => a.x.date.localeCompare(b.x.date)),
  );
  const phoneFor = (name: string, personId: string | null) => data.phoneFor(name, personId);
  const targets = (c: Card) =>
    hasPeople(c.type)
      ? named(c).map((p) => ({ name: p.name, phone: phoneFor(p.name, p.personId) }))
      : [{ name: c.title, phone: String(c.d.phone ?? '') || phoneFor(c.title, (c.d.personId as string) ?? null) }];

  // One person
  const theirs = $derived(
    all.map((r) => ({ ...r, as: namesOn(r.c).find((x) => x.key === normName(who)) })).filter((r) => !!r.as),
  );
</script>

<button type="button" class="btn sm" onclick={onback}>← Back to planner</button>

{#snippet row(r: Row, extra?: string, both = false)}
  <button type="button" class="btn lrow" onclick={() => nav.details(r.e.plan.id, r.c.id)}>
    <span class="ttl">{r.c.title}<small>{CARD_TYPES[r.c.type].label} · {where(r)}</small></span>
    <span class="pills">
      {#if extra}<span class="pill">{extra}</span>{/if}
      {#if !extra || both}<Pills tree={r.e.tree} card={r.c} full />{/if}
    </span>
  </button>
{/snippet}

{#if kind === 'blockers'}
  <h2 class="lhead">
    {blocked.length
      ? `To sort out: ${blocked.length} ${blocked.length === 1 ? 'card' : 'cards'}`
      : 'Nothing to sort out'}{scopeName ? ` in ${scopeName}` : ''}
  </h2>
  {#if !job}
    <p class="empty">Every card has what it needs.</p>
  {:else}
    <div class="chips">
      {#each jobs as j (j.key)}
        <button type="button" class="btn sm chip" aria-pressed={job.key === j.key} onclick={() => (chosen = j.key)}>
          {j.rows.length}
          {j.rows.length === 1 ? j.one : j.many}
        </button>
      {/each}
    </div>
  {/if}
  {#if scope}
    <button type="button" class="btn sm" onclick={() => nav.blockers('', null)}>Show the whole planner</button>
  {/if}
  {#each rows as r (r.e.plan.id + r.c.id)}
    <div class="pbox" class:sorted={r.sorted} data-testid="sort-out">
      <div class="phead">
        <span class="ttl">{r.c.title}<small>{entries.length > 1 && !scope ? where(r) : inPlan(r)}</small></span>
        {#if r.sorted}<span class="pill ok">Sorted</span>{/if}
        <button
          type="button"
          class="btn sm"
          aria-label="Details for {r.c.title}"
          onclick={() => nav.details(r.e.plan.id, r.c.id)}
        >
          Details ›
        </button>
      </div>
      <Quick {data} plan={r.e.plan} tree={r.e.tree} access={r.e.access} card={r.c} job={shownJob} />
    </div>
  {/each}
{:else if kind === 'transport'}
  <h2 class="lhead">{moving.length ? `Transport and fuel: ${kwachaShort(moveTotal)}` : 'No transport needed yet'}</h2>
  {#if !moving.length}
    <Empty icon="travel" title="No transport to arrange">
      <p>Nobody is marked as needing transport money, and no hire has fuel or transport costs.</p>
    </Empty>
  {/if}
  {#each moving as r (r.e.plan.id + r.c.id)}
    {@render row(
      r,
      !r.e.tree.moneyOn(r.c.id) ? 'Needs transport' : r.t.amount > 0 ? kwachaShort(r.t.amount) : 'Amount not set',
    )}
  {/each}
{:else if kind === 'reminders'}
  <h2 class="lhead">Reminders</h2>
  {#if !dates.length}
    <p class="empty">
      Nothing is coming up. Reminders come from the dates on cards and from a card’s own reminder: open the card’s
      Details, then “Reminder”.
    </p>
  {/if}
  {#each [['overdue', 'Overdue'], ['today', 'Today'], ['week', 'In the next 7 days'], ['later', 'Later']] as [b, label] (b)}
    {@const rows = dates.filter((r) => r.bucket === b)}
    {#if rows.length}
      <h3 class="lhead">{label}: {rows.length}</h3>
      {#each rows as r (r.e.plan.id + r.c.id + r.x.date + r.x.label)}
        {@const ts = targets(r.c)}
        <div class="pbox" data-testid="reminder">
          <div class="phead">
            <span class="ttl">
              {r.c.title}<small>
                {[r.x.label, where(r), ts.map((w) => w.name).join(', ') || 'Nobody responsible'].join(' · ')}
              </small>
            </span>
            <span class="pills">
              <span class="pill {b === 'overdue' ? 'bad' : b === 'today' ? 'warn' : ''}">{longDate(r.x.date)}</span>
              {#each ts as w (w.name)}
                {@const n = waNumber(w.phone)}
                {@const msg = encodeURIComponent(
                  linked(nudgeText(r.c, r.e.plan.title, r.x, w.name), r.e.plan.id, r.c.id),
                )}
                {#if n}
                  <a class="pill" href="https://wa.me/{n}?text={msg}" target="_blank" rel="noopener">
                    WhatsApp {firstName(w.name)}
                  </a>
                  <a class="pill" href="sms:+{n}?&body={msg}">SMS {firstName(w.name)}</a>
                {:else}
                  <span class="pill">No number for {firstName(w.name)}</span>
                {/if}
              {/each}
              <button
                type="button"
                class="btn sm"
                aria-label="Open {r.c.title}"
                onclick={() => nav.details(r.e.plan.id, r.c.id)}
              >
                Open
              </button>
            </span>
          </div>
        </div>
      {/each}
    {/if}
  {/each}
{:else}
  <h2 class="lhead">{who}: {theirs.length} {theirs.length === 1 ? 'card' : 'cards'}</h2>
  {#if !theirs.length}<p class="empty">This person isn’t on any card.</p>{/if}
  {#each theirs as r (r.e.plan.id + r.c.id)}{@render row(r, r.as!.role, true)}{/each}
{/if}
