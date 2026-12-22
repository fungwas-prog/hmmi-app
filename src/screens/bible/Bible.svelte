<script lang="ts">
  import { here } from '../../lib/device';
  import { immerse, readingMode } from '../../lib/reading.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    BOOKS,
    NEW_TESTAMENT,
    parseRef,
    segments,
    TRANSLATIONS,
    versesLabel,
    type BibleBook,
    type Translation,
  } from '../../../shared/bible';
  import { bibleContent } from '../../lib/content/bible.svelte';
  import Modal from '../../lib/Modal.svelte';
  import VoiceSettings from '../../lib/VoiceSettings.svelte';
  import {
    canSpeak,
    castVoice,
    loadVoices,
    pause as wait,
    prepare,
    say,
    speech,
    type Reading,
  } from '../../lib/speech.svelte';
  import { castBook, type Role } from '../../../shared/cast';

  /** A passage to open at (from Home's readings); otherwise where the reader left off. */
  let { open = null }: { open?: { book: number; chapter: number; verse?: number } | null } = $props();

  const KEY = 'hmmi:bible';
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}');
    } catch {
      return {};
    }
  })();
  const start = untrack(() => open);
  let tr = $state<Translation>(saved.tr === 'BSB' ? 'BSB' : 'KJV');
  let bookNo = $state<number>(start?.book ?? saved.book ?? 43);
  let chapter = $state<number>(start?.chapter ?? saved.chapter ?? 3);
  let size = $state<number>(saved.size ?? 18);
  let red = $state<boolean>(saved.red ?? true);
  let rate = $state<number>(saved.rate ?? 1);
  let verse = $state<number | null>(start?.verse ?? null);

  // Verses chosen by tapping or clicking (several at once): copy, share or read them.
  let chosen = $state<number[]>([]);
  let copied = $state('');
  function choose(n: number) {
    // A drag to select part of the text is the reader's own selection, not a tap.
    if ((getSelection()?.toString() ?? '').trim()) return;
    chosen = chosen.includes(n) ? chosen.filter((x) => x !== n) : [...chosen, n];
    copied = '';
  }
  const chosenText = $derived.by(() => {
    if (!chosen.length) return '';
    const vs = [...chosen].sort((a, b) => a - b);
    const words = vs.map((n) => `${n} ${verses[n - 1] ? plain(verses[n - 1]!) : ''}`).join(' ');
    return `${versesLabel(bookNo, chapter, vs)} (${tr})\n${words}`;
  });
  function plain(v: string): string {
    return segments(v, undefined)
      .map((x) => x.text)
      .join('');
  }
  async function copyChosen() {
    try {
      await navigator.clipboard.writeText(chosenText);
      copied = 'Copied';
    } catch {
      copied = 'Could not copy: select the text and copy it instead';
    }
  }
  async function shareChosen() {
    if (navigator.share) {
      await navigator.share({ text: chosenText }).catch(() => {});
    } else window.open(`https://wa.me/?text=${encodeURIComponent(chosenText)}`, '_blank', 'noopener');
  }

  let book = $state<BibleBook | null>(null);
  let loading = $state(true);
  let missing = $state(false);
  let picking = $state<'book' | 'chapter' | null>(null);
  let typed = $state('');
  let typedError = $state('');
  let reading = $state<{ verse: number; paused: boolean } | null>(null);
  let saveMsg = $state('');
  let readMsg = $state('');
  let total = $state<{ books: number; mb: number } | null>(null);

  function remember() {
    localStorage.setItem(KEY, JSON.stringify({ tr, book: bookNo, chapter, size, red, rate }));
  }

  async function load() {
    loading = true;
    missing = false;
    const b = await bibleContent.book(tr, bookNo);
    book = b;
    missing = !b;
    loading = false;
    if (b && chapter > b.c.length) chapter = b.c.length;
    remember();
    if (verse) {
      await tick();
      document.getElementById(`v${verse}`)?.scrollIntoView({ block: 'center' });
    }
  }

  $effect(() => {
    void tr;
    void bookNo;
    void load();
  });
  $effect(() => {
    void bibleContent.info(tr).then((i) => {
      total = i ? { books: i.books.length, mb: Math.round(i.bytes / 1e6) } : null;
      void bibleContent.countSaved(tr);
    });
  });

  const verses = $derived(book?.c[chapter - 1] ?? []);
  const marks = $derived(red && book?.red ? (book.red[String(chapter)] ?? {}) : {});

  function go(b: number, c: number, v: number | null = null) {
    chosen = [];
    stopReading();
    verse = v;
    if (b !== bookNo) {
      bookNo = b;
      chapter = c;
      if (!v) window.scrollTo({ top: 0 });
    } else {
      chapter = c;
      remember();
      if (v) void tick().then(() => document.getElementById(`v${v}`)?.scrollIntoView({ block: 'center' }));
      else window.scrollTo({ top: 0 });
    }
    picking = null;
  }
  function next(by: number) {
    if (!book) return;
    const c = chapter + by;
    if (c >= 1 && c <= book.c.length) return go(bookNo, c);
    const b = bookNo + by;
    if (b < 1 || b > 66) return;
    // Previous book: open its last chapter once loaded.
    go(b, by > 0 ? 1 : 999);
  }
  // Swiping turns the page, as in a book: to the left for the next chapter, to the right for
  // the one before. Scrolling, pinching, selecting words and the phone's own swipe from the
  // edge of the screen (Back) are left alone.
  let textEl = $state<HTMLElement>();
  let touch: { x: number; y: number; t: number } | null = null;
  function touchStart(e: TouchEvent) {
    const p = e.touches[0]!;
    const edge = p.clientX < 24 || p.clientX > innerWidth - 24;
    touch = e.touches.length > 1 || edge ? null : { x: p.clientX, y: p.clientY, t: e.timeStamp };
  }
  function touchEnd(e: TouchEvent) {
    const from = touch;
    touch = null;
    if (!from || e.touches.length || (getSelection()?.toString() ?? '').trim()) return;
    const p = e.changedTouches[0]!;
    const dx = p.clientX - from.x;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(p.clientY - from.y) || e.timeStamp - from.t > 800) return;
    const by = dx < 0 ? 1 : -1;
    const was = `${bookNo} ${chapter}`;
    next(by);
    if (was === `${bookNo} ${chapter}` || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    void tick().then(() =>
      textEl?.animate(
        [
          { transform: `translateX(${by * 40}px)`, opacity: 0.2 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 180, easing: 'ease-out' },
      ),
    );
  }
  function submitTyped(e: SubmitEvent) {
    e.preventDefault();
    const r = parseRef(typed);
    if (!r) return void (typedError = 'Try e.g. John 3:16');
    typedError = '';
    typed = '';
    go(r.book, r.chapter, r.verse ?? null);
  }

  // Read aloud, verse by verse, carrying on into the next chapter (as in Version 55), with
  // the voice chosen in the Bible's settings. Pause stops and Resume starts the verse again:
  // the browser's own pause is unreliable on Android.
  loadVoices();
  let current: Reading | null = null;
  let run = 0;
  function speak(from: number) {
    readMsg = '';
    if (!canSpeak()) return void (readMsg = 'This phone cannot read aloud yet. Tap Voices to download a voice.');
    current?.stop();
    const token = ++run;
    const next = async (i: number) => {
      if (token !== run || !reading || reading.paused) return;
      if (i > verses.length) {
        if (book && chapter < book.c.length) {
          chapter += 1;
          remember();
          void tick().then(() => next(1));
        } else stopReading();
        return;
      }
      reading = { verse: i, paused: false };
      document.getElementById(`v${i}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const parts = voicesFor(i);
      // What follows this verse, each part in its own voice.
      const more = book && chapter < book.c.length ? chapter + 1 : 0;
      const after = [1, 2, 3].flatMap((n) =>
        i + n <= verses.length ? voicesFor(i + n) : more ? voicesFor(i + n - verses.length, more) : [],
      );
      try {
        for (const [k, part] of parts.entries()) {
          // A moment when someone else starts to speak.
          if (k > 0) await wait(120);
          if (token !== run || reading?.paused) return;
          current = say(part.text, rate, part.key, part.pitch);
          prepare([...parts.slice(k), ...after]);
          await current.done;
          if (token !== run || reading?.paused) return;
        }
      } catch {
        if (token === run) {
          stopReading();
          readMsg = 'This voice could not read here. Tap Voices to choose another.';
        }
        return;
      }
      // A breath between verses.
      await wait(250);
      void next(i + 1);
    };
    reading = { verse: from, paused: false };
    void next(from);
  }
  // Character voices (BSB): who speaks, from the quotation marks (shared/cast.ts).
  // The whole book at once: a speech can carry on into the next chapter.
  const bsbCast = $derived(tr === 'BSB' && speech.cast && book ? castBook(book.c, book.christ) : null);
  /** A verse in the voices that read it: by speaker (BSB), or the words of Christ (KJV). */
  function voicesFor(i: number, ch = chapter): { text: string; key?: string; pitch?: number }[] {
    const verse = book?.c[ch - 1]?.[i - 1];
    const cast = bsbCast?.[ch - 1];
    if (!verse) return [];
    // (A closing ” alone is not read.)
    if (cast?.[i - 1])
      return cast[i - 1]!.filter((s) => /[\p{L}\d]/u.test(s.text)).map((s) => ({ text: s.text, ...castVoice(s.role) }));
    // KJV: who speaks is stored with our text (content/bible/KJV-voices.json).
    const kjv = tr === 'KJV' && speech.cast ? book?.voices?.[String(ch)]?.[String(i)] : undefined;
    if (kjv)
      return kjv
        .map(([role, end], k) => ({ text: verse.slice(k ? kjv[k - 1]![1] : 0, end), ...castVoice(role as Role) }))
        .filter((p) => /[\p{L}\d]/u.test(p.text));
    const mark = tr === 'KJV' && speech.christ ? book?.red?.[String(ch)]?.[String(i)] : undefined;
    const parts: { text: string; key?: string }[] = [];
    for (const seg of mark ? segments(verse, mark) : [{ text: verse, red: false }]) {
      const key = seg.red ? speech.christ : undefined;
      const last = parts.at(-1);
      if (last && last.key === key) last.text += seg.text;
      else parts.push({ text: seg.text, key });
    }
    return parts;
  }
  function pause() {
    if (!reading) return;
    if (reading.paused) return speak(reading.verse);
    reading = { ...reading, paused: true };
    run++;
    current?.stop();
  }
  function stopReading() {
    run++;
    current?.stop();
    current = null;
    reading = null;
  }
  /** Where the reading is; a wait for the voice is said, so it is not taken for the end. */
  const readingText = $derived(
    !reading
      ? ''
      : `${reading.paused ? 'Paused' : speech.waiting ? 'Getting the voice ready for' : 'Reading'} verse ${reading.verse}…`,
  );
  /** Where to begin: the verses chosen, or the first one on the screen (verse 1 at the top). */
  function startAt(): number {
    if (chosen.length) return Math.min(...chosen);
    const top = document.querySelector('.bible .nav')?.getBoundingClientRect().bottom ?? 0;
    const foot = document.querySelector('.dock')?.getBoundingClientRect().top ?? innerHeight;
    const seen = (n: number) => {
      const b = document.getElementById(`v${n}`)?.getBoundingClientRect();
      return !!b && b.top >= Math.max(0, top) - 4 && b.top < foot;
    };
    if (verse && seen(verse)) return verse;
    return verses.findIndex((_, i) => seen(i + 1)) + 1 || 1;
  }

  // The voices, over the page. The reading waits meanwhile, and goes on after.
  let voices = $state(false);
  let downloading = $state<{ id: string; pct: number } | null>(null);
  let held = false;
  function openVoices() {
    held = !!reading && !reading.paused;
    if (held) pause();
    readMsg = '';
    voices = true;
  }
  function closeVoices() {
    voices = false;
    if (held && reading?.paused) pause();
    held = false;
  }
  onDestroy(stopReading);

  async function saveOffline() {
    saveMsg = '';
    const failed = await bibleContent.saveAll(tr);
    saveMsg =
      failed === -1
        ? 'Connect to the internet to save for offline'
        : failed > 0
          ? `Saved, except ${failed} that could not be downloaded`
          : `Saved on ${here} for offline use`;
  }
</script>

<section class="bible" style="--bb-size: {size}px" aria-labelledby="bb-title">
  <div class="bar">
    <label>
      <span class="visually-hidden">Translation</span>
      <select bind:value={tr} onchange={remember}>
        {#each Object.entries(TRANSLATIONS) as [k, label] (k)}<option value={k}>{k} · {label}</option>{/each}
      </select>
    </label>
  </div>

  <!-- Always in reach at the top of the screen, as the player is at the foot. -->
  <div class="nav immerse-hide up" data-testid="bible-nav">
    <button class="btn" onclick={() => next(-1)} aria-label="Previous chapter">‹</button>
    <button class="btn ref" onclick={() => (picking = picking ? null : 'book')} aria-expanded={!!picking}>
      <span id="bb-title">{BOOKS[bookNo - 1]} {chapter}</span> ▾
    </button>
    <button class="btn" onclick={() => next(1)} aria-label="Next chapter">›</button>
    {#if picking}
      <div class="picker">
        <form class="typed" onsubmit={submitTyped}>
          <label class="grow">
            <span class="visually-hidden">Go to a passage</span>
            <input bind:value={typed} placeholder="Type e.g. John 3:16, Ps 23, 1 Cor 13" autocomplete="off" />
          </label>
          <button class="btn btn-primary">Go</button>
        </form>
        {#if typedError}<p class="hint" role="alert">{typedError}</p>{/if}
        <div class="tabs" role="tablist">
          <button role="tab" aria-selected={picking === 'book'} onclick={() => (picking = 'book')}>Book</button>
          <button role="tab" aria-selected={picking === 'chapter'} onclick={() => (picking = 'chapter')}>
            Chapter
          </button>
        </div>
        {#if picking === 'book'}
          {#each [['Old Testament', 0, NEW_TESTAMENT], ['New Testament', NEW_TESTAMENT, 66]] as [title, from, to] (title)}
            <h3 class="sub">{title}</h3>
            <div class="grid books">
              {#each BOOKS.slice(Number(from), Number(to)) as name, i (name)}
                <button
                  class:on={Number(from) + i + 1 === bookNo}
                  onclick={() => {
                    if (Number(from) + i + 1 !== bookNo) go(Number(from) + i + 1, 1);
                    picking = 'chapter';
                  }}
                >
                  {name}
                </button>
              {/each}
            </div>
          {/each}
        {:else if book}
          <div class="grid chapters">
            {#each book.c as _c, i (i)}
              <button class:on={i + 1 === chapter} onclick={() => go(bookNo, i + 1)}>{i + 1}</button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <div class="tools">
    <button class="btn" onclick={() => ((size = Math.max(13, size - 2)), remember())} aria-label="Smaller text">
      A−
    </button>
    <button class="btn" onclick={() => ((size = Math.min(28, size + 2)), remember())} aria-label="Larger text">
      A+
    </button>
    <button
      class="btn"
      aria-pressed={readingMode.on}
      onclick={readingMode.toggle}
      title="While you scroll down, the bars are put away; scroll up a little to bring them back"
    >
      Reading mode{readingMode.on ? ': on' : ''}
    </button>
    {#if tr === 'KJV'}
      <label class="check">
        <input type="checkbox" bind:checked={red} onchange={remember} /> Words of Christ in red
      </label>
    {/if}
  </div>

  {#if loading}
    <p class="hint" aria-busy="true">Opening {BOOKS[bookNo - 1]} {chapter}…</p>
  {:else if missing}
    <p class="hint" role="alert">
      No internet, and this book is not saved on {here}. Tap “Save the {tr} for offline” below next time you are online.
    </p>
  {:else}
    <!-- A swipe is a second way: the arrows above do the same by tap or keyboard. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="text" lang="en" bind:this={textEl} use:immerse ontouchstart={touchStart} ontouchend={touchEnd}>
      {#each verses as v, i (i)}
        <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
        <p
          id="v{i + 1}"
          class:here={verse === i + 1 || reading?.verse === i + 1}
          class:chosen={chosen.includes(i + 1)}
          role="button"
          tabindex="0"
          aria-pressed={chosen.includes(i + 1)}
          aria-label="Verse {i + 1}"
          onclick={() => choose(i + 1)}
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              choose(i + 1);
            }
          }}
        >
          <sup>{i + 1}</sup>
          {#each segments(v, marks[String(i + 1)]) as s, j (j)}
            {#if s.red && s.italic}<em class="wj">{s.text}</em>{:else if s.red}<span class="wj">
                {s.text}
              </span>{:else if s.italic}<em>{s.text}</em>{:else}{s.text}{/if}
          {/each}
        </p>
      {/each}
    </div>
  {/if}

  <details class="offline">
    <summary>
      On {here}: {bibleContent.saved[tr] ?? 0} of {total?.books ?? 66} books ({tr})
    </summary>
    {#if bibleContent.saving}
      <p aria-live="polite">Saving… {bibleContent.saving.done} / {bibleContent.saving.total}</p>
      <button class="btn" onclick={() => bibleContent.stop()}>Stop</button>
    {:else}
      <button
        class="btn btn-primary"
        onclick={saveOffline}
        disabled={(bibleContent.saved[tr] ?? 0) >= (total?.books ?? 66)}
      >
        {(bibleContent.saved[tr] ?? 0) >= (total?.books ?? 66)
          ? `The ${tr} is saved`
          : `Save the ${tr} for offline (about ${total?.mb ?? 4} MB)`}
      </button>
    {/if}
    {#if saveMsg}<p role="status">{saveMsg}</p>{/if}
  </details>

  <!-- Always in reach at the foot of the screen, wherever one is in the chapter. -->
  <div class="dock immerse-hide" class:keep={!!reading} data-testid="bible-player">
    {#if chosen.length}
      <div class="chosenbar" role="toolbar" aria-label="Selected verses">
        <b>{versesLabel(bookNo, chapter, chosen)}</b>
        <button class="btn small" onclick={copyChosen}><Icon name="copy" size={18} /> Copy</button>
        <button class="btn small" onclick={shareChosen}>↗ Share</button>
        <button class="btn small" onclick={() => speak(Math.min(...chosen))}>
          <Icon name="speaker" size={18} /> Read from here
        </button>
        <button class="btn small" onclick={() => ((chosen = []), (copied = ''))}>✕ Clear</button>
        {#if copied}<span role="status">{copied}</span>{/if}
      </div>
    {/if}
    {#if readMsg}<p class="note" role="alert">{readMsg}</p>{/if}
    {#if reading || downloading}
      <p class="note" aria-live="polite">
        {[readingText, downloading ? `Downloading a voice: ${downloading.pct}%` : ''].filter(Boolean).join(' · ')}
      </p>
    {/if}
    <div class="read" role="group" aria-label="Read aloud">
      {#if reading}
        <button class="btn" onclick={pause}>{reading.paused ? '▶ Resume' : '❚❚ Pause'}</button>
        <button class="btn" onclick={stopReading}>■ Stop</button>
      {:else}
        <button class="btn btn-primary" onclick={() => speak(startAt())} disabled={!verses.length}>
          <Icon name="speaker" size={18} /> Read aloud
        </button>
        <label class="speed">
          <span class="visually-hidden">Reading speed</span>
          <select bind:value={rate} onchange={remember}>
            <option value={0.8}>Speed: slow</option>
            <option value={1}>Speed: normal</option>
            <option value={1.2}>Speed: fast</option>
          </select>
        </label>
      {/if}
      <button class="btn voice" onclick={openVoices} aria-haspopup="dialog">Voices</button>
    </div>
  </div>
</section>

<Modal title="Reading voices" open={voices} onclose={closeVoices}>
  <VoiceSettings {rate} christ cast bind:busy={downloading} />
</Modal>

<style>
  .bible {
    max-width: var(--measure-read);
    margin: 0 auto;
  }
  select,
  .typed input {
    width: 100%;
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .nav {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 0.5rem;
    position: sticky;
    top: 0;
    z-index: 7;
    margin: 0.35rem -0.25rem;
    padding: calc(0.4rem + env(safe-area-inset-top)) 0.25rem 0.4rem;
    background: var(--c-bg);
  }
  .ref {
    font-size: var(--text-lg);
    color: var(--c-brand);
  }
  .picker {
    padding: 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    /* Over the verses, wherever one is in the chapter. */
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    /* Clear of the tabs at the foot of a phone, so the last row (Revelation) can be reached. */
    max-height: calc(100dvh - 16.5rem - env(safe-area-inset-bottom));
    padding-bottom: 1rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.2);
  }
  .typed {
    display: flex;
    gap: 0.5rem;
  }
  .grow {
    flex: 1;
  }
  .tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    margin: 0.75rem 0 0.25rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .tabs button {
    border: 0;
    background: var(--c-bg);
    font-weight: 600;
    color: var(--c-muted);
  }
  .tabs button[aria-selected='true'] {
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .sub {
    margin: 0.75rem 0 0.25rem;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .grid {
    display: grid;
    gap: 0.35rem;
  }
  .books {
    grid-template-columns: repeat(auto-fill, minmax(8.75rem, 1fr));
  }
  .chapters {
    grid-template-columns: repeat(auto-fill, minmax(3rem, 1fr));
    margin-top: 0.5rem;
  }
  .grid button {
    min-height: var(--tap);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-bg);
    font-size: var(--text-sm);
  }
  .grid button.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    font-weight: 700;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }
  .tools .btn {
    padding: 0 0.75rem;
  }
  /* Just above the tabs on a phone; at the foot of the page where the tabs are at the side. */
  .dock {
    position: sticky;
    bottom: calc(3.5rem + env(safe-area-inset-bottom));
    z-index: 6;
    display: grid;
    gap: 0.45rem;
    margin: 1rem -0.25rem 0;
    padding: 0.5rem 0.6rem;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius-lg);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.14);
  }
  .read {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .read .btn {
    padding: 0 0.7rem;
    white-space: nowrap;
  }
  .read .voice {
    margin-left: auto;
  }
  .note {
    margin: 0;
    font-size: var(--text-sm);
  }
  @media (min-width: 720px) {
    .dock {
      bottom: 0;
    }
  }
  .speed select {
    width: auto;
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: var(--tap);
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  .text {
    font-family: var(--font-hymn);
    font-size: var(--bb-size);
    line-height: 1.6;
    /* A short chapter can be swiped too. Sideways is ours; up, down and pinch are the browser's. */
    min-height: 50dvh;
    touch-action: pan-y pinch-zoom;
  }
  .text p {
    margin: 0 0 0.4em;
    padding: 0.1em 0.3em;
    border-radius: 6px;
  }
  .text p.here {
    background: var(--c-accent);
  }
  .text p {
    cursor: pointer;
    user-select: text;
    -webkit-user-select: text;
    -webkit-tap-highlight-color: transparent;
  }
  .text p.chosen {
    background: #fff3c4;
    box-shadow: inset 3px 0 0 #f0b429;
    color: #1b1f24;
  }
  .text p:focus-visible {
    outline: 2px solid var(--c-brand);
  }
  .chosenbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
    padding-bottom: 0.45rem;
    border-bottom: 1px solid var(--c-border);
  }
  .chosenbar .small {
    min-height: 40px;
    padding: 0 0.8rem;
  }
  sup {
    font-family: var(--font);
    /* (Large enough to find a verse by its number when the preacher names it.) */
    font-size: 0.72em;
    font-weight: 600;
    color: var(--c-muted);
    margin-right: 0.2em;
  }
  .wj {
    color: #c0142b;
  }
  .hint {
    color: var(--c-muted);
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
  @media (prefers-color-scheme: dark) {
    .wj {
      color: #ff8a8a;
    }
  }
</style>
