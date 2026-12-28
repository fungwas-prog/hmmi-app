<script lang="ts">
  import Empty from '../../lib/Empty.svelte';
  import { backTabs } from '../../lib/backTabs.svelte';
  import { here } from '../../lib/device';
  import { onDestroy, untrack } from 'svelte';
  import { closed, opened } from '../../lib/back';
  import { AUTO_KEY, autoDownload } from '../../lib/content/background';
  import {
    bookEntries,
    BOOK_LABEL,
    search,
    topicCounts,
    type Book,
    type Entry,
    type Hymnal,
  } from '../../../shared/hymns';
  import type { HymnPrefs } from '../../lib/content/prefs.svelte';
  import HymnPage from './HymnPage.svelte';
  import type { HymnTimings } from '../../lib/content/timings.svelte';
  import { hymnsContent } from '../../lib/content/hymns.svelte';
  import { tunePath } from '../../../shared/hymns';
  import { heard, like, pick, type DjBook } from '../../../shared/dj';
  import type { DjControl } from './dj';

  let {
    hymnal,
    prefs,
    timings = null,
    elder = false,
  }: { hymnal: Hymnal; prefs: HymnPrefs; timings?: HymnTimings | null; elder?: boolean } = $props();

  const books: Record<Book, Entry[]> = $derived({
    z: bookEntries(hymnal, 'z'),
    '1908': bookEntries(hymnal, '1908'),
    sdah: bookEntries(hymnal, 'sdah'),
  });
  const entries = $derived(books[prefs.book]);
  const byKey = $derived(
    new Map(
      Object.values(books)
        .flat()
        .map((e) => [e.key, e]),
    ),
  );

  let mode = $state<'number' | 'titles' | 'favourites' | 'topics'>('number');
  // The phone's Back returns to the tab one was on before.
  backTabs(
    () => mode,
    (v) => (mode = v),
  );
  let digits = $state('');
  let q = $state('');
  let topic = $state<string | null>(null);
  let open = $state<Entry | null>(null);
  let message = $state('');

  const found = $derived(search(entries, q));
  const topics = $derived(topicCounts(entries));
  const favourites = $derived(prefs.favourites.map((k) => byKey.get(k)).filter((e): e is Entry => !!e));
  const recent = $derived(prefs.recent.map((k) => byKey.get(k)).filter((e): e is Entry => !!e));

  function show(e: Entry) {
    open = e;
    prefs.opened(e.key);
    message = '';
  }
  // Opened from the app's search: that hymn.
  untrack(() => {
    const e = byKey.get(sessionStorage.getItem('hmmi:open-hymn') ?? '');
    sessionStorage.removeItem('hmmi:open-hymn');
    if (e) return show(e);
    // …or from a hymn number in a programme or in service notes: in the book it names, else
    // the book in use.
    const at = JSON.parse(sessionStorage.getItem('hmmi:open-hymn-no') ?? 'null') as { n: number; book?: Book } | null;
    sessionStorage.removeItem('hmmi:open-hymn-no');
    if (!at) return;
    const hit = byKey.get(`${at.book ?? prefs.book}:${at.n}`);
    if (hit) show(hit);
    else message = `No hymn number ${at.n} in this book.`;
  });
  // A hymn open is a step the phone's Back returns from (to the list it was opened from).
  let backStep = 0;
  $effect(() => {
    const isOpen = !!open;
    untrack(() => {
      if (isOpen && !backStep)
        backStep = opened(() => {
          backStep = 0;
          open = null;
        });
      else if (!isOpen && backStep) {
        closed(backStep);
        backStep = 0;
      }
    });
  });
  onDestroy(() => {
    if (backStep) closed(backStep);
  });
  function press(d: string) {
    if (digits.length < 3) digits += d;
    message = '';
  }
  // A laptop's own keys work the number pad: digits, Backspace and Enter.
  function typed(e: KeyboardEvent) {
    if (mode !== 'number' || open || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') digits = digits.slice(0, -1);
    else if (e.key === 'Enter' && digits) openNumber();
    else return;
    e.preventDefault();
  }
  function openNumber() {
    const n = Number(digits);
    const e = entries.find((x) => x.num === n);
    if (e) {
      digits = '';
      show(e);
    } else message = `No hymn ${n} in this book`;
  }
  let saveMsg = $state('');
  let auto = $state(autoDownload());
  async function saveTunes() {
    saveMsg = '';
    const m = hymnsContent.manifest;
    const favPaths = m ? favourites.map((e) => tunePath(e, m.tunes)).filter((p): p is string => !!p) : [];
    const failed = await hymnsContent.saveAllTunes(favPaths);
    saveMsg =
      failed === -1
        ? 'Connect to the internet (with Data Saver off) to save the music.'
        : failed > 0
          ? `Saved, except ${failed} that could not be downloaded.`
          : `Saved on ${here} for offline use.`;
  }
  const totalTunes = $derived(
    hymnsContent.manifest
      ? hymnsContent.manifest.tunes.cis.length +
          hymnsContent.manifest.tunes.sdah.length +
          (hymnsContent.manifest.tunes.elder?.length ?? 0)
      : 0,
  );

  // ---- Auto DJ (kept on this phone: on/off and which hymns) ----
  const DJ_KEY = 'hmmi:dj';
  const djSaved = (() => {
    try {
      return JSON.parse(localStorage.getItem(DJ_KEY) ?? '{}') as { on?: boolean; book?: DjBook };
    } catch {
      return {};
    }
  })();
  let djOn = $state(djSaved.on ?? false);
  let djBook = $state<DjBook>(djSaved.book ?? 'mix');
  let autoplay = $state(false);
  let heardRecently: number[] = [];
  const saveDj = () => localStorage.setItem(DJ_KEY, JSON.stringify({ on: djOn, book: djBook }));
  // Hymns Auto DJ can play: words in the app and a tune.
  const playable = $derived(
    hymnsContent.manifest
      ? [...books.z, ...books.sdah].filter(
          (e) => e.verses.length && !e.hymn.cr && tunePath(e, hymnsContent.manifest!.tunes),
        )
      : [],
  );
  const favN = $derived(new Set(favourites.map((e) => e.hymn.n)));
  const dj: DjControl = $derived({
    on: djOn,
    book: djBook,
    setOn: (on) => {
      djOn = on;
      saveDj();
    },
    setBook: (b) => {
      djBook = b;
      saveDj();
    },
    next: (cur) => pick(playable, cur, prefs.dj, favN, djBook, heardRecently, Date.now()),
    heard: (e, fraction) => {
      prefs.saveDj(heard(prefs.dj, e.hymn.n, fraction, Date.now()));
      heardRecently = [e.hymn.n, ...heardRecently.filter((n) => n !== e.hymn.n)].slice(0, 40);
    },
    advance: (e) => {
      if (e.book !== prefs.book) prefs.setBook(e.book);
      show(e);
      autoplay = true;
    },
    like: (e, v) => {
      prefs.saveDj(like(prefs.dj, e.hymn.n, v));
      message = '';
    },
    likeOf: (e) => prefs.dj.like[e.hymn.n] ?? 0,
  });

  function step(e: Entry, by: number) {
    const list = entries;
    const i = list.findIndex((x) => x.key === e.key);
    const next = list[i + by];
    if (next) show(next);
  }
</script>

<svelte:window onkeydown={typed} />

{#if open}
  <HymnPage
    entry={open}
    {prefs}
    {timings}
    {elder}
    {dj}
    bind:autoplay
    {byKey}
    onback={() => (open = null)}
    onprev={() => open && step(open, -1)}
    onnext={() => open && step(open, 1)}
    onopen={show}
  />
{:else}
  <section class="hymns" aria-labelledby="hy-title">
    <h2 id="hy-title" class="visually-hidden">Hymns</h2>
    <label class="book">
      <span class="visually-hidden">Hymn book</span>
      <select value={prefs.book} onchange={(e) => prefs.setBook(e.currentTarget.value as Book)}>
        {#each Object.entries(BOOK_LABEL) as [b, label] (b)}<option value={b}>{label}</option>{/each}
      </select>
    </label>

    <div class="segs gap" role="tablist" aria-label="Find a hymn by">
      {#each [['number', 'Number'], ['titles', 'Titles'], ['favourites', '★ Favourites'], ['topics', 'Topics']] as [m, label] (m)}
        <button role="tab" aria-selected={mode === m} onclick={() => ((mode = m as typeof mode), (topic = null))}>
          {label}
        </button>
      {/each}
    </div>

    {#if mode === 'number'}
      <div class="keypad">
        <output class="display" class:ask={!digits} aria-live="polite" aria-label="Hymn number">
          {digits || 'Type the hymn number'}
        </output>
        <div class="keys">
          {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as d (d)}
            <button onclick={() => press(d)}>{d}</button>
          {/each}
          <button onclick={() => (digits = digits.slice(0, -1))} aria-label="Delete">⌫</button>
          <button onclick={() => press('0')}>0</button>
          <button class="go" onclick={openNumber} disabled={!digits}>Open</button>
        </div>
        {#if message}<p class="msg" role="status">{message}</p>{/if}
      </div>
      {#if recent.length}
        <h3 class="sub">Recent</h3>
        <ul class="list">
          {#each recent as e (e.key)}
            <li><button class="row" onclick={() => show(e)}><b>{e.num}</b> {e.title}</button></li>
          {/each}
        </ul>
      {/if}
    {:else if mode === 'titles'}
      <label class="search">
        <span class="visually-hidden">Search hymns</span>
        <input type="search" bind:value={q} placeholder="Search title, first line or words…" autocomplete="off" />
      </label>
      <ul class="list">
        {#each found.results as e (e.key)}
          <li>
            <button class="row" onclick={() => show(e)}>
              <b>{e.num}</b> <span>{e.title}</span>
            </button>
          </li>
        {:else}
          <li class="empty">No hymn found.</li>
        {/each}
      </ul>
      {#if found.total > found.results.length}
        <p class="msg">Showing {found.results.length} of {found.total} — type more to narrow it down.</p>
      {/if}
    {:else if mode === 'favourites'}
      {#if favourites.length}
        <ul class="list">
          {#each favourites as e (e.key)}
            <li><button class="row" onclick={() => show(e)}><b>{e.num}</b> {e.title}</button></li>
          {/each}
        </ul>
      {:else}
        <Empty icon="star" title="No favourites yet"><p>Open a hymn and tap ☆ Add to favourites.</p></Empty>
      {/if}
    {:else if topic}
      <button class="btn back" onclick={() => (topic = null)}>‹ All topics</button>
      <h3 class="sub">{topic}</h3>
      <ul class="list">
        {#each entries.filter((e) => e.topics.includes(topic!)) as e (e.key)}
          <li><button class="row" onclick={() => show(e)}><b>{e.num}</b> {e.title}</button></li>
        {/each}
      </ul>
    {:else}
      <ul class="list">
        {#each topics as t (t.topic)}
          <li>
            <button class="row" onclick={() => (topic = t.topic)}>
              <span>{t.topic}</span> <small>{t.count} ›</small>
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <details class="offline">
      <summary>Music on {here}: {Math.min(hymnsContent.tunesSaved, totalTunes)} of {totalTunes} tunes</summary>
      <p>
        The words of every hymn are already on {here}. Tunes are kept once played; save them all now to play any hymn
        without internet (about {hymnsContent.manifest ? Math.round(hymnsContent.manifest.tunes.bytes / 1e6) : 14} MB, favourites
        first). Best done on Wi-Fi.
      </p>
      {#if hymnsContent.saving}
        <p aria-live="polite">Saving… {hymnsContent.saving.done} / {hymnsContent.saving.total}</p>
        <button class="btn" onclick={() => hymnsContent.stop()}>Stop</button>
      {:else}
        <button class="btn btn-primary" onclick={saveTunes} disabled={hymnsContent.tunesSaved >= totalTunes}>
          {hymnsContent.tunesSaved >= totalTunes ? 'All tunes saved' : 'Save all tunes'}
        </button>
      {/if}
      {#if saveMsg}<p role="status">{saveMsg}</p>{/if}
      <label class="auto">
        <input
          type="checkbox"
          checked={auto}
          onchange={(e) => {
            auto = e.currentTarget.checked;
            localStorage.setItem(AUTO_KEY, auto ? 'on' : 'off');
          }}
        />
        Save the music and the Bible automatically when on Wi-Fi
      </label>
    </details>
  </section>
{/if}

<style>
  .auto {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: var(--tap);
  }
  .auto input {
    width: 22px;
    height: 22px;
  }
  .hymns {
    max-width: var(--measure-read);
    margin: 0 auto 5rem;
  }
  .book {
    display: block;
    margin-bottom: 0.5rem;
  }
  .book select,
  .search input {
    width: 100%;
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    font-weight: 600;
  }
  .search input {
    font-weight: 400;
  }
  .keypad {
    max-width: 20rem;
    margin: 0 auto;
  }
  .display {
    display: block;
    min-height: 3.5rem;
    padding: 0.75rem;
    text-align: center;
    font-size: var(--text-xl);
    font-weight: 700;
    border-radius: var(--radius);
    background: var(--c-surface);
    border: 1px solid var(--c-border);
  }
  /* (The prompt is quieter than the digits it makes way for.) */
  .display.ask {
    font-size: var(--text-lg);
    font-weight: 500;
    color: var(--c-muted);
  }
  .keys {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
  .keys button {
    min-height: 56px;
    font-size: var(--text-xl);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .keys .go {
    background: var(--c-brand);
    color: var(--c-brand-ink);
    font-size: var(--text);
    font-weight: 700;
  }
  .keys .go:disabled {
    background: var(--c-surface);
    color: var(--c-muted);
    opacity: 0.6;
  }
  .list {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .list li + li {
    border-top: 1px solid var(--c-border);
  }
  /* Wider screens: the hymns in two columns, wider page. */
  @media (min-width: 860px) {
    .hymns {
      max-width: var(--measure-work);
    }
    .list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .list li:nth-child(2) {
      border-top: 0;
    }
    .list li:nth-child(odd) {
      border-right: 1px solid var(--c-border);
    }
  }
  .row {
    display: flex;
    gap: 0.75rem;
    align-items: baseline;
    width: 100%;
    min-height: 52px;
    padding: 0.5rem 0.75rem;
    border: 0;
    background: none;
    text-align: left;
  }
  .row b {
    min-width: 2.5rem;
    color: var(--c-brand);
  }
  .row small {
    margin-left: auto;
    color: var(--c-muted);
  }
  .sub {
    margin: 1.25rem 0 0.25rem;
    font-size: var(--text);
    color: var(--c-muted);
  }
  .msg,
  .empty {
    color: var(--c-muted);
    text-align: center;
  }
  .empty {
    padding: 1rem;
  }
  .offline {
    margin-top: 1.5rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .offline summary {
    min-height: var(--tap);
    display: flex;
    align-items: center;
    font-weight: 600;
    cursor: pointer;
  }
  .back {
    margin-bottom: 0.25rem;
  }
</style>
