<script lang="ts">
  /** One search for the whole app (shared/find.ts): type, tap, and go straight there. */
  import { onDestroy, untrack } from 'svelte';
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import Avatar from './Avatar.svelte';
  import { getDb } from './firebase';
  import { syncFor } from './sync/index.svelte';
  import { CardsData } from './data/cards.svelte';
  import { hymnsContent } from './content/hymns.svelte';
  import { findMoney, rollForSearch, type FoundMoney, type FoundPerson } from './find';
  import { findRef, findTitles, hymnNumber } from '../../shared/find';
  import { BOOK_LABEL, bookEntries, search, type Entry } from '../../shared/hymns';
  import { findPeople } from '../../shared/people';
  import { churchDate } from '../../shared/attendance';
  import { isTreasurer, screensFor, type Role, type Tab } from '../../shared/roles';
  import type { Ref } from '../../shared/bible';
  import type { IconName } from '../../shared/icons';

  let {
    uid,
    roles,
    personId,
    labels,
    onjump,
    onbible,
    onclose,
  }: {
    uid: string;
    roles: Role[];
    personId: string;
    labels: Record<Tab, string>;
    /** Opens a screen afresh (it reads what to open from the session). */
    onjump: (t: Tab) => void;
    onbible: (r: Ref) => void;
    onclose: () => void;
  } = $props();

  let q = $state('');
  const today = churchDate(Date.now());
  const screens = $derived(screensFor(roles));

  // Each is read once, when the search opens.
  let people = $state<FoundPerson[]>([]);
  let cards = $state<CardsData | null>(null);
  let gone = false;
  untrack(() => {
    void hymnsContent.load();
    if (screens.includes('people'))
      rollForSearch()
        .then((p) => (people = p))
        .catch(() => {});
    void Promise.all([getDb(), syncFor(uid)]).then(([db, sync]) => {
      if (!gone) cards = new CardsData(db, sync, uid, roles, personId, '', true);
    });
  });
  onDestroy(() => {
    gone = true;
    cards?.close();
  });

  const hymns = $derived.by((): Entry[] => {
    const h = hymnsContent.hymnal;
    const text = q.trim();
    if (!h || !text) return [];
    const books = (['z', '1908', 'sdah'] as const).map((b) => bookEntries(h, b));
    const n = hymnNumber(text);
    if (n !== null) return books.flatMap((list) => list.filter((e) => e.num === n));
    return text.length < 3 ? [] : books.flatMap((list) => search(list, text, 3).results).slice(0, 6);
  });
  const ref = $derived(findRef(q));
  const found = $derived(q.trim().length < 2 ? [] : findPeople(people, q, 6));
  const planner = $derived.by(() => {
    if (!cards || q.trim().length < 2) return [];
    const d = cards;
    return findTitles(
      d.plans
        .filter((p) => d.access(p).see)
        .flatMap((p) => {
          const tree = d.treeFor(p);
          return [
            { title: p.title, plan: p.id, card: null as string | null, where: p.date },
            ...tree.cards
              .filter((c) => tree.perm(c.id).see)
              .map((c) => ({
                title: c.title,
                plan: p.id,
                card: c.id as string | null,
                where: [p.title, ...tree.path(c.id).map((x) => x.title)].join(' › '),
              })),
          ];
        }),
      q,
    );
  });
  const pages = $derived(
    findTitles(
      screens.map((t) => ({ title: labels[t], tab: t })),
      q,
      3,
    ),
  );

  let money = $state<FoundMoney[]>([]);
  $effect(() => {
    const text = q;
    money = [];
    const wait = setTimeout(
      () =>
        void findMoney(text, today, isTreasurer(roles)).then((m) => {
          if (text === q) money = m;
        }),
      250,
    );
    return () => clearTimeout(wait);
  });

  function open(tab: Tab, key = '', value = '') {
    if (key) sessionStorage.setItem(key, value);
    onclose();
    onjump(tab);
  }
  function openMoney(m: FoundMoney) {
    if (m.kind === 'request') return open('expenses', 'hmmi:open-request', m.id);
    sessionStorage.setItem('hmmi:finance-view', 'receipts');
    open('finance', 'hmmi:open-receipt', JSON.stringify({ id: m.id, date: m.date }));
  }
  const some = $derived(!!(ref || hymns.length || found.length || planner.length || pages.length || money.length));
  let box = $state<HTMLInputElement>();
  $effect(() => box?.focus());
</script>

{#snippet hit(icon: IconName, title: string, sub: string, go: () => void, person = false)}
  <li>
    <button class="hit" onclick={go} data-testid="found">
      {#if person}<Avatar name={title} size={34} />{:else}<span class="ico"><Icon name={icon} size={20} /></span>{/if}
      <span class="txt">
        <b>{title}</b>{#if sub}<span class="sub">{sub}</span>{/if}
      </span>
    </button>
  </li>
{/snippet}

<Modal title="Search the app" {onclose}>
  <label class="q">
    <span class="visually-hidden">Search the app</span>
    <input
      bind:this={box}
      bind:value={q}
      type="search"
      placeholder={screens.includes('people') ? 'A name, hymn, verse or card' : 'A hymn, verse or card'}
      autocomplete="off"
      enterkeyhint="search"
    />
  </label>
  {#if !q.trim()}
    <p class="muted">
      Type {#if screens.includes('people')}a person’s name,{/if} a hymn number or its words, a verse (John 3:16), a planner
      card, or a {isTreasurer(roles) ? 'receipt or ' : ''}request number.
    </p>
  {:else}
    <ul aria-label="Found">
      {#each money as m (m.id)}
        {@render hit(m.kind === 'receipt' ? 'finance' : 'expenses', m.id, m.text, () => openMoney(m))}
      {/each}
      {#if ref}
        {@const r = ref}
        {@render hit('bible', r.label, 'Bible', () => {
          onclose();
          onbible(r.ref);
        })}
      {/if}
      {#each found as p (p.id)}
        {@render hit(
          'people',
          p.name,
          [p.knownAs !== p.name ? p.knownAs : '', p.phone].filter(Boolean).join(' · '),
          () => open('people', 'hmmi:open-person', p.id),
          true,
        )}
      {/each}
      {#each planner as c (`${c.plan}/${c.card}`)}
        {@render hit('planner', c.title, c.where, () =>
          open('planner', 'hmmi:cards', JSON.stringify({ view: 'tree', plan: c.plan, card: c.card })),
        )}
      {/each}
      {#each hymns as h (h.key)}
        {@render hit('hymns', `${h.num}. ${h.title}`, BOOK_LABEL[h.book], () => open('hymns', 'hmmi:open-hymn', h.key))}
      {/each}
      {#each pages as p (p.tab)}
        {@render hit(p.tab, p.title, 'Page', () => open(p.tab))}
      {/each}
    </ul>
    {#if !some}<p class="muted" role="status">Nothing found for “{q.trim()}”.</p>{/if}
  {/if}
</Modal>

<style>
  /* (The sheet has its own close: the browser's cross inside the box is one too many.) */
  input[type='search']::-webkit-search-cancel-button {
    display: none;
  }
  .q input {
    width: 100%;
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .muted {
    color: var(--c-muted);
  }
  ul {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
  }
  li + li {
    border-top: 1px solid var(--c-border);
  }
  .hit {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    min-height: 52px;
    padding: 0.4rem 0.25rem;
    border: 0;
    background: none;
    color: inherit;
    text-align: left;
  }
  .hit:hover {
    background: var(--c-accent);
  }
  .ico {
    flex: none;
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 9px;
    background: var(--c-accent);
    color: var(--c-brand);
  }
  .txt {
    display: grid;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .sub {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
</style>
