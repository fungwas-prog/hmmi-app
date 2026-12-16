<script lang="ts">
  /**
   * A service's notes as a study to read: a full-screen page over Home or the Library,
   * with sections to jump to, Bible references that open the passage, a text size that
   * is remembered, and reading aloud sentence by sentence.
   *
   * Phone Back (or Escape) closes it, as the Bible layer does; a passage opened from it
   * closes back to the study.
   */
  import { onDestroy, onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import type { Ref } from '../../shared/bible';
  import type { SermonNote } from '../../shared/library';
  import { plain, studyOf, type Block, type Piece } from '../../shared/study';
  import { canSpeak, loadVoices, prepare, say, type Reading } from './speech.svelte';

  let { note, onbible, onclose }: { note: SermonNote; onbible: (r: Ref) => void; onclose: () => void } = $props();

  const study = $derived(studyOf(note));
  const title = $derived(note.sermonTitle || `${note.service} notes`);
  const date = $derived(
    new Date(`${note.date}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }),
  );

  // Text size, remembered on this phone.
  const SIZE_KEY = 'hmmi:study-size';
  const SIZES = [0.9, 1, 1.12, 1.25, 1.4];
  let size = $state(
    SIZES.includes(Number(localStorage.getItem(SIZE_KEY))) ? Number(localStorage.getItem(SIZE_KEY)) : 1,
  );
  function resize(step: number) {
    size = SIZES[Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(size) + step))]!;
    localStorage.setItem(SIZE_KEY, String(size));
  }

  // The parts to jump to, in reading order.
  const parts = $derived([
    { id: 'overview', label: 'Overview' },
    ...study.sections.map((s) => ({ id: s.id, label: s.title.length > 28 ? `${s.title.slice(0, 26)}…` : s.title })),
    ...(study.takeaways.length ? [{ id: 'takeaways', label: 'Takeaways' }] : []),
    ...(study.prayerPoints.length ? [{ id: 'prayer', label: 'Prayer' }] : []),
  ]);

  let scroller = $state<HTMLElement>();
  let progress = $state(0);
  function jump(id: string) {
    scroller?.querySelector(`[data-part="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function onscroll() {
    if (!scroller) return;
    const max = scroller.scrollHeight - scroller.clientHeight;
    progress = max > 0 ? Math.min(100, Math.round((scroller.scrollTop / max) * 100)) : 100;
  }

  // Reading aloud: one sentence at a time (long utterances stop early on some phones),
  // and Pause stops and remembers the sentence (pause/resume is unreliable on Android).
  const blockText = (b: Block) => (b.kind === 'list' ? b.items.map(plain).join('. ') : plain(b.pieces));
  const sentences = (text: string) =>
    text
      .split(/(?<=[.!?;])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
  const queue = $derived.by(() => {
    const q: { part: string; text: string }[] = [];
    const push = (part: string, text: string) => sentences(text).forEach((t) => q.push({ part, text: t }));
    push('overview', [title, note.preacher ? `by ${note.preacher}` : ''].filter(Boolean).join(', ') + '.');
    if (study.bigIdea) push('overview', plain(study.bigIdea));
    for (const s of study.sections) {
      push(s.id, `${s.title}.`);
      for (const b of s.blocks) push(s.id, blockText(b));
    }
    if (study.takeaways.length) {
      push('takeaways', 'Key takeaways.');
      study.takeaways.forEach((t) => push('takeaways', plain(t)));
    }
    if (study.prayerPoints.length) {
      push('prayer', 'Prayer points.');
      study.prayerPoints.forEach((t) => push('prayer', plain(t)));
    }
    return q;
  });
  loadVoices();
  let at = $state(-1); // the sentence being read, or -1
  let playing = $state(false);
  const speakingPart = $derived(at >= 0 ? queue[at]?.part : undefined);
  const rate = (() => {
    try {
      return Number(JSON.parse(localStorage.getItem('hmmi:bible') ?? '{}').rate) || 1;
    } catch {
      return 1;
    }
  })();
  // The voice is the one chosen in the Bible (Reading voice); one sentence at a time.
  let current: Reading | null = null;
  let run = 0;
  let failed = $state(false);
  async function read(i: number, token: number) {
    if (token !== run) return;
    if (i >= queue.length) return stop();
    const was = queue[at]?.part;
    at = i;
    playing = true;
    if (queue[i]!.part !== was) jump(queue[i]!.part);
    if (queue[i + 1]) prepare(queue[i + 1]!.text);
    current = say(queue[i]!.text, rate);
    try {
      await current.done;
    } catch {
      if (token === run) {
        stop();
        failed = true;
      }
      return;
    }
    void read(i + 1, token);
  }
  function halt() {
    run++;
    current?.stop();
    current = null;
  }
  function play() {
    halt();
    failed = false;
    void read(Math.max(0, at), run);
  }
  function pause() {
    halt();
    playing = false;
  }
  function stop() {
    halt();
    playing = false;
    at = -1;
  }
  /** The first sentence of the part before or after the one being read. */
  function skip(step: 1 | -1) {
    const ids = parts.map((p) => p.id);
    const here = ids.indexOf(queue[Math.max(0, at)]?.part ?? 'overview');
    const target = ids[Math.max(0, Math.min(ids.length - 1, here + step))];
    const i = queue.findIndex((q) => q.part === target);
    if (i < 0) return;
    halt();
    void read(i, run);
  }

  // Phone Back closes the study (a history entry of its own), as for the Bible layer.
  let back: HTMLButtonElement | undefined = $state();
  const opener = document.activeElement as HTMLElement | null;
  function close() {
    if (history.state?.hmmiStudy) history.back();
    else onclose();
  }
  function onpop() {
    if (!history.state?.hmmiStudy) onclose();
  }
  function onkey(e: KeyboardEvent) {
    // Escape belongs to whatever is open over the study (a passage, the Bible).
    if (e.key === 'Escape' && history.state?.hmmiStudy && !document.querySelector('dialog[open]')) close();
  }
  onMount(() => {
    history.pushState({ hmmiStudy: true }, '');
    addEventListener('popstate', onpop);
    addEventListener('keydown', onkey);
    document.documentElement.style.overflow = 'hidden';
    back?.focus();
  });
  onDestroy(() => {
    stop();
    removeEventListener('popstate', onpop);
    removeEventListener('keydown', onkey);
    document.documentElement.style.overflow = '';
    if (history.state?.hmmiStudy) history.back();
    opener?.focus?.();
  });
</script>

{#snippet text(pieces: Piece[])}{#each pieces as p, i (i)}{#if p.ref}<a
        class="ref"
        href="#bible"
        onclick={(e) => {
          e.preventDefault();
          onbible(p.ref!);
        }}
        aria-label="Read {p.text}"
      >
        {p.text}
      </a>{:else}{p.text}{/if}{/each}{/snippet}

<div
  class="reader"
  role="dialog"
  aria-modal="true"
  aria-labelledby="study-title"
  style:--study-size={size}
  data-testid="study-reader"
>
  <div class="top">
    <div class="bar">
      <button class="icon" bind:this={back} onclick={close} aria-label="Close the study">
        <Icon name="back" size={22} />
      </button>
      <span class="where">{note.service}</span>
      <span class="grow"></span>
      <button class="icon aa" onclick={() => resize(-1)} disabled={size === SIZES[0]} aria-label="Smaller text">
        A−
      </button>
      <button
        class="icon aa"
        onclick={() => resize(1)}
        disabled={size === SIZES[SIZES.length - 1]}
        aria-label="Larger text"
      >
        A+
      </button>
    </div>
    {#if parts.length > 1}
      <nav class="parts" aria-label="Parts of the study">
        {#each parts as p (p.id)}
          <button class:on={speakingPart === p.id} onclick={() => jump(p.id)}>{p.label}</button>
        {/each}
      </nav>
    {/if}
    <div class="track" aria-hidden="true"><div class="fill" style:width="{progress}%"></div></div>
  </div>

  <div class="scroll" bind:this={scroller} {onscroll}>
    <div class="layout" class:outlined={parts.length > 1}>
      {#if parts.length > 1}
        <nav class="outline" aria-label="In this study">
          <span class="outline-head">In this study</span>
          {#each parts as p (p.id)}
            <button class:on={speakingPart === p.id} onclick={() => jump(p.id)}>{p.label}</button>
          {/each}
        </nav>
      {/if}
      <article class="page">
        <section class="part cover" class:speaking={speakingPart === 'overview'} data-part="overview">
          <p class="eyebrow">{date} · {study.minutes} min read</p>
          <h2 id="study-title">{title}</h2>
          {#if note.preacher}<p class="by">{note.preacher}</p>{/if}
          {#if study.bigIdea}
            <div class="idea">
              <span class="label">The big idea</span>
              <p>{@render text(study.bigIdea)}</p>
            </div>
          {/if}
          {#if study.readings.length}
            <div class="readings">
              <span class="label">Scripture</span>
              {#each study.readings as r, i (i)}
                {#if r.ref}
                  <button class="chip" onclick={() => onbible(r.ref!)} aria-label="Read {r.label}">
                    <Icon name="bible" size={16} />
                    {r.label}
                  </button>
                {:else}<span class="chip">{r.label}</span>{/if}
              {/each}
            </div>
          {/if}
        </section>

        {#each study.sections as s (s.id)}
          <section
            class="part"
            class:speaking={speakingPart === s.id}
            class:programme={s.kind === 'programme'}
            data-part={s.id}
          >
            <h3>{s.title}</h3>
            {#each s.blocks as b, i (i)}
              {#if b.kind === 'quote'}
                <blockquote>{@render text(b.pieces)}</blockquote>
              {:else if b.kind === 'list' && b.ordered}
                <ol>
                  {#each b.items as item, j (j)}<li>{@render text(item)}</li>{/each}
                </ol>
              {:else if b.kind === 'list'}
                <ul>
                  {#each b.items as item, j (j)}<li>{@render text(item)}</li>{/each}
                </ul>
              {:else}
                <p>{@render text(b.pieces)}</p>
              {/if}
            {/each}
          </section>
        {/each}

        {#if study.takeaways.length}
          <section class="part take" class:speaking={speakingPart === 'takeaways'} data-part="takeaways">
            <h3>Key takeaways</h3>
            <ol>
              {#each study.takeaways as t, i (i)}<li>{@render text(t)}</li>{/each}
            </ol>
          </section>
        {/if}
        {#if study.prayerPoints.length}
          <section class="part pray" class:speaking={speakingPart === 'prayer'} data-part="prayer">
            <h3>Prayer points</h3>
            <ul>
              {#each study.prayerPoints as t, i (i)}<li>{@render text(t)}</li>{/each}
            </ul>
          </section>
        {/if}
      </article>
    </div>
  </div>

  {#if canSpeak()}
    <div class="dock" role="group" aria-label="Read aloud">
      {#if at >= 0}
        <button class="icon" onclick={() => skip(-1)} aria-label="Previous part"><Icon name="prev" size={20} /></button>
      {/if}
      {#if playing}
        <button class="btn btn-primary" onclick={pause}><Icon name="pause" size={18} /> Pause</button>
      {:else}
        <button class="btn btn-primary" onclick={play}>
          <Icon name="play" size={18} />
          {at >= 0 ? 'Carry on' : 'Listen'}
        </button>
      {/if}
      {#if at >= 0}
        <button class="icon" onclick={() => skip(1)} aria-label="Next part"><Icon name="next" size={20} /></button>
        <button class="btn" onclick={stop}>Stop</button>
      {/if}
    </div>
    {#if failed}
      <p class="fail" role="status">
        This voice could not read here. Choose another in the Bible, under Reading voice.
      </p>
    {/if}
  {/if}
</div>

<style>
  .reader {
    position: fixed;
    inset: 0;
    /* Over the tab bar (30); under the full Bible opened from it (50). */
    z-index: 45;
    display: flex;
    flex-direction: column;
    background: var(--c-bg);
    color: var(--c-text);
  }
  .top {
    padding-top: env(safe-area-inset-top);
    background: var(--c-surface);
    border-bottom: 1px solid var(--c-border);
    box-shadow: var(--shadow-sm);
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.25rem 0.5rem;
  }
  .where {
    font-weight: 600;
    color: var(--c-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .grow {
    flex: 1;
  }
  .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    background: none;
    border-radius: var(--radius);
    color: var(--c-brand);
    font-weight: 700;
  }
  @media (hover: hover) {
    .icon:hover:not(:disabled) {
      background: var(--c-surface-hover);
    }
  }
  .icon:disabled {
    opacity: 0.4;
  }
  .aa {
    font-size: 1.05rem;
  }
  .parts {
    display: flex;
    gap: 0.4rem;
    overflow-x: auto;
    padding: 0 0.75rem 0.5rem;
    scrollbar-width: none;
  }
  .parts button {
    flex: none;
    min-height: 36px;
    padding: 0 0.8rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-bg);
    font-size: var(--text-sm);
    font-weight: 600;
    white-space: nowrap;
  }
  .parts button.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    color: var(--c-brand);
  }
  .track {
    height: 3px;
    background: var(--c-border);
  }
  .fill {
    height: 100%;
    background: var(--c-brand);
    transition: width 0.1s linear;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .outline {
    display: none;
  }
  .page {
    max-width: var(--measure-read);
    margin: 0 auto;
    padding: 1rem 1rem 6rem;
    font-size: calc(1.0625rem * var(--study-size, 1));
    line-height: 1.65;
  }
  /* Big tablets in landscape and computers: the outline beside the text, not above it. */
  @media (min-width: 1024px) {
    .layout.outlined {
      display: grid;
      grid-template-columns: 14rem minmax(0, var(--measure-read));
      justify-content: center;
      gap: 1.5rem;
      padding: 0 1.5rem;
    }
    .layout.outlined .page {
      margin: 0;
      padding-top: 1.25rem;
    }
    /* (The pills above are only there when the outline is.) */
    .parts {
      display: none;
    }
    .outline {
      position: sticky;
      top: 1.25rem;
      align-self: start;
      display: grid;
      gap: 0.2rem;
      max-height: calc(100dvh - 8rem);
      overflow-y: auto;
      margin-top: 1.25rem;
      padding: 0.6rem;
      border: 1px solid var(--c-border);
      border-radius: var(--radius-lg);
      background: var(--c-surface);
      box-shadow: var(--shadow-sm);
    }
    .outline-head {
      padding: 0.25rem 0.6rem 0.4rem;
      color: var(--c-muted);
      font-size: 0.8125rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }
    .outline button {
      min-height: var(--tap);
      padding: 0.35rem 0.6rem;
      border: 0;
      border-radius: var(--radius);
      background: none;
      color: var(--c-text);
      font-size: var(--text-sm);
      text-align: left;
    }
    .outline button.on {
      background: var(--c-accent);
      color: var(--c-brand);
      font-weight: 700;
    }
  }
  @media (min-width: 1024px) and (hover: hover) {
    .outline button:hover {
      background: var(--c-surface-hover);
    }
  }
  .part {
    margin: 0 0 1rem;
    padding: 1rem 1.15rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius-lg);
    background: var(--c-surface);
    box-shadow: var(--shadow-sm);
    scroll-margin-top: 0.75rem;
    transition: border-color 0.2s ease;
  }
  .part.speaking {
    border-color: var(--c-brand);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--c-brand) 30%, transparent);
  }
  .cover {
    border-left: 4px solid var(--c-brand);
  }
  .eyebrow {
    margin: 0;
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .cover h2 {
    margin: 0.25rem 0 0;
    font-family: var(--font-hymn);
    font-size: 1.6em;
    line-height: 1.25;
  }
  .by {
    margin: 0.25rem 0 0;
    color: var(--c-muted);
  }
  .label {
    display: block;
    margin-bottom: 0.25rem;
    color: var(--c-brand);
    font-size: var(--text-sm);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .idea {
    margin-top: 0.85rem;
    padding: 0.75rem 0.9rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .idea p {
    margin: 0;
    font-family: var(--font-hymn);
    font-size: 1.1em;
  }
  .readings {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: 0.85rem;
  }
  .readings .label {
    flex-basis: 100%;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: var(--tap);
    padding: 0 0.85rem;
    border: 1px solid color-mix(in srgb, var(--c-brand) 35%, var(--c-border));
    border-radius: 999px;
    background: var(--c-surface);
    color: var(--c-brand);
    font-weight: 600;
    font-size: var(--text-sm);
  }
  h3 {
    margin: 0 0 0.5rem;
    font-size: 1.2em;
    line-height: 1.3;
  }
  .part p {
    margin: 0 0 0.6rem;
  }
  .part p:last-child {
    margin-bottom: 0;
  }
  ul,
  ol {
    margin: 0 0 0.6rem;
    padding-left: 1.3rem;
  }
  li + li {
    margin-top: 0.3rem;
  }
  blockquote {
    margin: 0.5rem 0 0.75rem;
    padding: 0.25rem 0 0.25rem 0.9rem;
    border-left: 3px solid var(--c-brand);
    font-family: var(--font-hymn);
    font-style: italic;
  }
  .programme {
    background: var(--c-bg);
    box-shadow: none;
  }
  .take {
    border-left: 4px solid var(--c-ok);
  }
  .pray {
    border-left: 4px solid var(--c-wait);
  }
  /* A Bible reference in the text: a link that opens the passage. */
  .ref {
    color: var(--c-brand);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.15em;
    cursor: pointer;
  }
  .dock {
    position: absolute;
    left: 50%;
    bottom: calc(0.75rem + env(safe-area-inset-bottom));
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-surface);
    box-shadow: var(--shadow-md);
  }
  .fail {
    position: absolute;
    left: 1rem;
    right: 1rem;
    bottom: calc(4.75rem + env(safe-area-inset-bottom));
    margin: 0;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
    font-size: var(--text-sm);
    text-align: center;
  }
  .dock .btn {
    border-radius: 999px;
  }
</style>
