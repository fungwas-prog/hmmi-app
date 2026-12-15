<script lang="ts">
  import Icon from '../Icon.svelte';
  /**
   * A rich document editor (Tiptap, on ProseMirror): headings, bold, italic,
   * underline, highlight, lists, quotes, alignment, tables, links, undo, and
   * scripture inserted from the Bible on the phone. Content is HTML limited to what
   * the editor allows, so nothing unsafe is ever shown.
   */
  import { onDestroy, onMount } from 'svelte';
  import { Editor } from '@tiptap/core';
  import StarterKit from '@tiptap/starter-kit';
  import Highlight from '@tiptap/extension-highlight';
  import Superscript from '@tiptap/extension-superscript';
  import TextAlign from '@tiptap/extension-text-align';
  import { TableKit } from '@tiptap/extension-table';
  import { CharacterCount, Placeholder } from '@tiptap/extensions';
  import Modal from '../Modal.svelte';
  import { parsePassage, passageVerses } from '../../../shared/workspace';
  import { TRANSLATIONS, type Translation } from '../../../shared/bible';

  let {
    content,
    editable = true,
    compact = false,
    onchange,
    onready,
  }: {
    content: string;
    editable?: boolean;
    /** Smaller, for showing published writing (e.g. a devotion). */
    compact?: boolean;
    onchange?: (html: string, text: string) => void;
    onready?: (api: {
      set: (html: string) => void;
      html: () => string;
      text: () => string;
      dom: () => HTMLElement;
    }) => void;
  } = $props();

  let el: HTMLDivElement;
  let editor = $state<Editor | null>(null);
  let tick = $state(0);
  let scripture = $state(false);
  let ref = $state('');
  let tr = $state<Translation>('KJV');
  let refError = $state('');
  let linking = $state(false);
  let href = $state('');

  onMount(() => {
    editor = new Editor({
      element: el,
      editable,
      content,
      extensions: [
        StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true } }),
        Highlight,
        Superscript,
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        TableKit.configure({ table: { resizable: false } }),
        Placeholder.configure({ placeholder: 'Start writing…' }),
        CharacterCount,
      ],
      editorProps: {
        attributes: { class: 'doc', 'aria-label': 'Document', role: 'textbox', 'aria-multiline': 'true' },
      },
      onTransaction: () => tick++,
      onUpdate: ({ editor: e }) => onchange?.(e.getHTML(), e.getText()),
    });
    onready?.({
      set: (html) => editor?.commands.setContent(html, { emitUpdate: false }),
      html: () => editor?.getHTML() ?? '',
      text: () => editor?.getText() ?? '',
      dom: () => el,
    });
  });
  onDestroy(() => editor?.destroy());

  // Each reads `tick`, so the toolbar follows every change in the editor.
  function on(name: string, attrs?: Record<string, unknown>) {
    void tick;
    return editor?.isActive(name, attrs) ?? false;
  }
  function centred() {
    void tick;
    return editor?.isActive({ textAlign: 'center' }) ?? false;
  }
  function can(what: 'undo' | 'redo') {
    void tick;
    return editor ? editor.can()[what]() : false;
  }
  const chain = () => editor!.chain().focus();

  async function insertScripture(e: SubmitEvent) {
    e.preventDefault();
    refError = '';
    const p = parsePassage(ref);
    if (!p) return void (refError = 'Write it like John 3:16-18 or Psalm 23');
    const { bibleContent } = await import('../content/bible.svelte');
    const book = await bibleContent.book(tr, p.book);
    if (!book) return void (refError = 'This book is not on the phone yet. Connect to the internet once.');
    const verses = passageVerses(book.c, p);
    if (!verses.length) return void (refError = `${p.label} is not in the Bible`);
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    chain()
      .insertContent(
        `<blockquote><p><strong>${esc(p.label)} (${tr})</strong></p><p>${verses
          .map((v) => `<sup>${v.n}</sup> ${esc(v.text)}`)
          .join(' ')}</p></blockquote><p></p>`,
      )
      .run();
    scripture = false;
    ref = '';
  }

  function setLink(e: SubmitEvent) {
    e.preventDefault();
    const url = href.trim();
    if (!url) chain().unsetLink().run();
    else if (/^https?:\/\//.test(url)) chain().extendMarkRange('link').setLink({ href: url }).run();
    linking = false;
  }
</script>

{#if editable && editor}
  <div class="toolbar" role="toolbar" aria-label="Formatting">
    <select
      aria-label="Paragraph style"
      value={on('heading', { level: 1 })
        ? '1'
        : on('heading', { level: 2 })
          ? '2'
          : on('heading', { level: 3 })
            ? '3'
            : '0'}
      onchange={(e) => {
        const v = Number(e.currentTarget.value);
        if (v)
          chain()
            .toggleHeading({ level: v as 1 | 2 | 3 })
            .run();
        else chain().setParagraph().run();
      }}
    >
      <option value="0">Text</option>
      <option value="1">Title</option>
      <option value="2">Heading</option>
      <option value="3">Subheading</option>
    </select>
    <span class="sep"></span>
    <button aria-label="Bold" aria-pressed={on('bold')} onclick={() => chain().toggleBold().run()}><b>B</b></button>
    <button aria-label="Italic" aria-pressed={on('italic')} onclick={() => chain().toggleItalic().run()}>
      <i>I</i>
    </button>
    <button aria-label="Underline" aria-pressed={on('underline')} onclick={() => chain().toggleUnderline().run()}>
      <u>U</u>
    </button>
    <button aria-label="Strike through" aria-pressed={on('strike')} onclick={() => chain().toggleStrike().run()}>
      <s>S</s>
    </button>
    <button aria-label="Highlight" aria-pressed={on('highlight')} onclick={() => chain().toggleHighlight().run()}>
      <mark>H</mark>
    </button>
    <span class="sep"></span>
    <button aria-label="Bullet list" aria-pressed={on('bulletList')} onclick={() => chain().toggleBulletList().run()}>
      •
    </button>
    <button
      aria-label="Numbered list"
      aria-pressed={on('orderedList')}
      onclick={() => chain().toggleOrderedList().run()}
    >
      1.
    </button>
    <button aria-label="Quote" aria-pressed={on('blockquote')} onclick={() => chain().toggleBlockquote().run()}>
      ❝
    </button>
    <span class="sep"></span>
    <button
      aria-label="Align left"
      aria-pressed={on('paragraph', { textAlign: 'left' })}
      onclick={() => chain().setTextAlign('left').run()}
    >
      ⇤
    </button>
    <button aria-label="Centre" aria-pressed={centred()} onclick={() => chain().setTextAlign('center').run()}>
      ≡
    </button>
    <span class="sep"></span>
    <button
      aria-label="Insert table"
      onclick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
    >
      ▦
    </button>
    {#if on('table')}
      <button aria-label="Add row" onclick={() => chain().addRowAfter().run()}>+row</button>
      <button aria-label="Add column" onclick={() => chain().addColumnAfter().run()}>+col</button>
      <button aria-label="Delete table" onclick={() => chain().deleteTable().run()}>✕▦</button>
    {/if}
    <button aria-label="Line" onclick={() => chain().setHorizontalRule().run()}>―</button>
    <button
      aria-label="Link"
      aria-pressed={on('link')}
      onclick={() => {
        href = (editor!.getAttributes('link').href as string | undefined) ?? '';
        linking = true;
      }}
    >
      <Icon name="link" size={18} />
    </button>
    <span class="sep"></span>
    <button class="wide" onclick={() => (scripture = true)}><Icon name="bible" size={18} /> Insert scripture</button>
    <span class="sep"></span>
    <button aria-label="Undo" disabled={!can('undo')} onclick={() => chain().undo().run()}> ↶ </button>
    <button aria-label="Redo" disabled={!can('redo')} onclick={() => chain().redo().run()}> ↷ </button>
  </div>
{/if}

<div class="page" class:compact bind:this={el}></div>

{#if scripture}
  <Modal title="Insert scripture" onclose={() => (scripture = false)}>
    <form class="form" onsubmit={insertScripture}>
      <label class="stack">Passage <input bind:value={ref} placeholder="e.g. John 3:16-18" autocomplete="off" /></label>
      <label class="stack">
        Translation
        <select bind:value={tr}>
          {#each Object.entries(TRANSLATIONS) as [k, v] (k)}<option value={k}>{v}</option>{/each}
        </select>
      </label>
      {#if refError}<p class="error" role="alert">{refError}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (scripture = false)}>Cancel</button>
        <button class="btn btn-primary">Insert</button>
      </div>
    </form>
  </Modal>
{/if}

{#if linking}
  <Modal title="Link" onclose={() => (linking = false)}>
    <form class="form" onsubmit={setLink}>
      <label class="stack">Address <input type="url" bind:value={href} placeholder="https://…" /></label>
      <p class="muted">Leave it empty to remove the link.</p>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (linking = false)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

<style>
  .toolbar {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
    align-items: center;
    padding: 0.35rem;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius) var(--radius) 0 0;
  }
  .toolbar button,
  .toolbar select {
    min-width: 38px;
    min-height: 38px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .toolbar select {
    border-color: var(--c-border);
    padding: 0 0.4rem;
  }
  .toolbar button[aria-pressed='true'] {
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .toolbar button:disabled {
    opacity: 0.4;
  }
  .toolbar .wide {
    padding: 0 0.6rem;
  }
  .sep {
    width: 1px;
    height: 24px;
    background: var(--c-border);
    margin: 0 0.15rem;
  }
  .page {
    background: #fff;
    color: #1b1f24;
    border: 1px solid var(--c-border);
    border-top: 0;
    border-radius: 0 0 var(--radius) var(--radius);
    min-height: 60vh;
  }
  .page :global(.doc) {
    outline: none;
    padding: 1.5rem clamp(1rem, 4vw, 3rem);
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 1.1rem;
    line-height: 1.6;
    min-height: 60vh;
  }
  .page.compact {
    min-height: 0;
    border: 0;
    border-radius: var(--radius);
  }
  .page.compact :global(.doc) {
    min-height: 0;
    padding: 0.5rem 0.75rem;
    font-size: 1.02rem;
  }
  .page :global(.doc h1) {
    font-size: 1.7rem;
    margin: 0.4em 0;
  }
  .page :global(.doc h2) {
    font-size: 1.3rem;
    margin: 1em 0 0.3em;
    color: #1a56a8;
  }
  .page :global(.doc h3) {
    font-size: 1.1rem;
    margin: 0.8em 0 0.2em;
  }
  .page :global(.doc blockquote) {
    margin: 0.6em 0;
    padding: 0.3em 1em;
    border-left: 4px solid #1a56a8;
    background: #f1f5fb;
  }
  .page :global(.doc table) {
    border-collapse: collapse;
    width: 100%;
    margin: 0.6em 0;
  }
  .page :global(.doc td),
  .page :global(.doc th) {
    border: 1px solid #c9d3e3;
    padding: 0.3em 0.5em;
    vertical-align: top;
  }
  .page :global(.doc th) {
    background: #eef3fb;
  }
  .page :global(.doc sup) {
    font-size: 0.65em;
    color: #1a56a8;
    font-weight: 700;
    margin-right: 0.15em;
  }
  .page :global(.doc mark) {
    background: #ffe58a;
  }
  .page :global(.doc a) {
    color: #1a56a8;
  }
  .page :global(.doc p.is-editor-empty:first-child::before) {
    content: attr(data-placeholder);
    color: #9aa4b2;
    float: left;
    height: 0;
    pointer-events: none;
  }
  .error {
    color: var(--c-bad);
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
</style>
