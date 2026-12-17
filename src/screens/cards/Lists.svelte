<script lang="ts">
  /** Lists across the planner: what is blocked, who needs transport, dates coming up, one person's cards. */
  import Pills from './Pills.svelte';
  import {
    CARD_TYPES,
    blockKind,
    bucketOf,
    cardDates,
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
  const where = (r: Row) => [r.e.plan.title, ...r.e.tree.path(r.c.id).map((p) => p.title)].join(' › ');

  // Blockers
  let filter = $state('');
  const blocked = $derived(all.map((r) => ({ ...r, bl: r.e.tree.blockers(r.c) })).filter((r) => r.bl.length));
  const kinds = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced whole, never changed in place
    const m = new Map<string, number>();
    for (const r of blocked) for (const b of r.bl) m.set(blockKind(b), (m.get(blockKind(b)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  });
  const tags = $derived(blocked.reduce((a, r) => a + r.bl.length, 0));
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
      .filter((r) => !r.c.done)
      .flatMap((r) => cardDates(r.c, r.e.tree).map((x) => ({ ...r, x, bucket: bucketOf(x.date, today, weekOn) })))
      .sort((a, b) => a.x.date.localeCompare(b.x.date)),
  );
  const phoneFor = (name: string, personId: string | null) =>
    data.phoneOf(personId) ??
    data.phoneOf([...data.roll.entries()].find(([, p]) => normName(p.name) === normName(name))?.[0] ?? null);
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
      ? `${tags} ${tags === 1 ? 'blocker' : 'blockers'} on ${blocked.length} ${blocked.length === 1 ? 'card' : 'cards'}`
      : 'Nothing is blocked'}{scopeName ? ` under ${scopeName}` : ''}
  </h2>
  {#if !blocked.length}
    <p class="empty">Every card has what it needs.</p>
  {:else}
    <div class="chips">
      <button type="button" class="btn sm chip" aria-pressed={filter === ''} onclick={() => (filter = '')}>
        All ({tags})
      </button>
      {#each kinds as [k, n] (k)}
        <button type="button" class="btn sm chip" aria-pressed={filter === k} onclick={() => (filter = k)}>
          {k} ({n})
        </button>
      {/each}
    </div>
  {/if}
  {#if scope}
    <button type="button" class="btn sm" onclick={() => nav.blockers('', null)}>
      Show blockers for the whole planner
    </button>
  {/if}
  {#each blocked.filter((r) => !filter || r.bl.some((b) => blockKind(b) === filter)) as r (r.e.plan.id + r.c.id)}
    {@render row(r)}
  {/each}
{:else if kind === 'transport'}
  <h2 class="lhead">{moving.length ? `Transport and fuel: ${kwachaShort(moveTotal)}` : 'No transport needed yet'}</h2>
  {#if !moving.length}
    <p class="empty">Nobody is marked as needing transport money, and no hire has fuel or transport costs.</p>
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
      Nothing is coming up. Reminders come from the dates on cards and from the “Remind on” date in a card’s Details.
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
                {@const msg = encodeURIComponent(nudgeText(r.c, r.e.plan.title, r.x, w.name))}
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
