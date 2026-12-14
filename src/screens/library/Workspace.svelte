<script lang="ts">
  /**
   * The Elders' workspace: sermons, Bible studies, Sabbath School and devotionals,
   * written here. Saved as you type (offline too); shared with the Elders or kept
   * private; earlier versions kept for bringing back; printed or saved for Word.
   */
  import { onDestroy } from 'svelte';
  import { collection, deleteDoc, doc, onSnapshot, orderBy, query, where, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import DocEditor from '../../lib/editor/DocEditor.svelte';
  import { DOC_KINDS, TEMPLATES, preachMinutes, wordCount, type DocKind } from '../../../shared/workspace';

  let { uid, name }: { uid: string; name: string } = $props();

  interface WorkDoc {
    id: string;
    title: string;
    kind: DocKind;
    content: string;
    text: string;
    words: number;
    private: boolean;
    ownerId: string;
    ownerName: string | null;
    updatedBy: string;
    updatedByName: string | null;
    updatedAt: number;
    pending: boolean;
  }
  interface Version {
    id: string;
    title: string;
    content: string;
    words: number;
    byName: string | null;
    at: number;
  }

  let shared = $state<WorkDoc[]>([]);
  let mine = $state<WorkDoc[]>([]);
  let ready = $state(false);
  let q = $state('');
  let kindFilter = $state<DocKind | ''>('');
  let openId = $state<string | null>(sessionStorage.getItem('hmmi:workdoc'));
  let creating = $state(false);
  let newKind = $state<DocKind>('sermon');
  let toast = $state('');
  const stops: Unsubscribe[] = [];

  const docs = $derived(
    [...new Map([...shared, ...mine].map((d) => [d.id, d])).values()].sort((a, b) => b.updatedAt - a.updatedAt),
  );
  const shown = $derived(
    docs.filter((d) => {
      if (kindFilter && d.kind !== kindFilter) return false;
      const w = q.toLowerCase().split(/\s+/).filter(Boolean);
      const hay = `${d.title} ${d.text}`.toLowerCase();
      return w.every((x) => hay.includes(x));
    }),
  );
  const current = $derived(docs.find((d) => d.id === openId) ?? null);
  const when = (ms: number) =>
    new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  function toDoc(id: string, d: Record<string, unknown>, pending: boolean): WorkDoc {
    const at = d.updatedAt as { toMillis?: () => number } | undefined;
    return {
      id,
      title: String(d.title ?? ''),
      kind: (d.kind as DocKind) ?? 'other',
      content: String(d.content ?? ''),
      text: String(d.text ?? ''),
      words: Number(d.words ?? 0),
      private: d.private === true,
      ownerId: String(d.ownerId ?? ''),
      ownerName: (d.ownerName as string | null) ?? null,
      updatedBy: String(d.updatedBy ?? ''),
      updatedByName: (d.updatedByName as string | null) ?? null,
      updatedAt: at?.toMillis?.() ?? Date.now(),
      pending,
    };
  }

  void getDb().then((db) => {
    const col = collection(db, 'workDocs');
    stops.push(
      onSnapshot(
        query(col, where('private', '==', false)),
        { includeMetadataChanges: true },
        (snap) => {
          shared = snap.docs.map((d) => toDoc(d.id, d.data(), d.metadata.hasPendingWrites));
          ready = true;
        },
        () => (ready = true),
      ),
      onSnapshot(
        query(col, where('ownerId', '==', uid)),
        { includeMetadataChanges: true },
        (snap) => (mine = snap.docs.map((d) => toDoc(d.id, d.data(), d.metadata.hasPendingWrites))),
        () => {},
      ),
    );
  });
  const onlineNow = () => (online = navigator.onLine);
  addEventListener('online', onlineNow);
  addEventListener('offline', onlineNow);
  onDestroy(() => {
    stops.forEach((x) => x());
    removeEventListener('online', onlineNow);
    removeEventListener('offline', onlineNow);
  });

  function show(id: string | null) {
    openId = id;
    if (id) sessionStorage.setItem('hmmi:workdoc', id);
    else sessionStorage.removeItem('hmmi:workdoc');
  }

  async function write(
    d: Pick<WorkDoc, 'id' | 'title' | 'kind' | 'content' | 'text' | 'private' | 'ownerId' | 'ownerName'>,
  ) {
    const sync = await syncFor(uid);
    await sync.submit({
      path: `workDocs/${d.id}`,
      data: {
        title: d.title.trim().slice(0, 200) || 'Untitled',
        kind: d.kind,
        content: d.content.slice(0, 900000),
        text: d.text.slice(0, 200000),
        words: wordCount(d.text),
        private: d.private,
        ownerId: d.ownerId,
        ownerName: d.ownerName,
        updatedByName: name.slice(0, 120) || null,
      },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Workspace: ${d.title}`,
    });
  }

  async function create() {
    const id = crypto.randomUUID().slice(0, 16);
    const title = {
      sermon: 'New sermon',
      study: 'New Bible study',
      sabbath: 'Sabbath School lesson',
      devotional: 'Devotional',
      other: 'Untitled',
    }[newKind];
    await write({
      id,
      title,
      kind: newKind,
      content: TEMPLATES[newKind],
      text: '',
      private: false,
      ownerId: uid,
      ownerName: name.slice(0, 120) || null,
    });
    creating = false;
    show(id);
  }

  // ---- The open document ----
  let api: { set: (h: string) => void; html: () => string; text: () => string; dom: () => HTMLElement } | null = null;
  let title = $state('');
  let kind = $state<DocKind>('sermon');
  let isPrivate = $state(false);
  let words = $state(0);
  let dirty = $state(false);
  let online = $state(navigator.onLine);
  const saving = $derived(current?.pending ? (online ? 'saving' : 'waiting') : dirty ? 'saving' : 'saved');
  let notice = $state('');
  let versions = $state<Version[] | null>(null);
  let preview = $state<Version | null>(null);
  let sureDelete = $state(false);
  let loadedFor = '';
  let lastVersion = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let versionStop: Unsubscribe | null = null;

  // Load the open document, and follow others' changes while it is open.
  $effect(() => {
    const d = current;
    if (!d) return;
    if (loadedFor !== d.id) {
      loadedFor = d.id;
      title = d.title;
      kind = d.kind;
      isPrivate = d.private;
      words = d.words;
      dirty = false;
      notice = '';
      versions = null;
      lastVersion = Date.now();
      api?.set(d.content);
      return;
    }
    if (!d.pending && d.updatedBy !== uid && api && d.content !== api.html()) {
      if (dirty) {
        // Both changed it: keep this phone's copy, and theirs as a version.
        void saveVersion(
          { title: d.title, content: d.content, words: d.words },
          `${d.updatedByName ?? 'Another Elder'} (their copy)`,
        );
        notice = `${d.updatedByName ?? 'Another Elder'} changed this too. Your writing is kept; theirs is in Versions.`;
      } else {
        api.set(d.content);
        title = d.title;
        words = d.words;
        notice = `Updated with ${d.updatedByName ?? 'another Elder'}'s changes.`;
      }
    }
  });

  function changed() {
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 1200);
  }
  async function save() {
    if (!current || !api) return;
    timer = null;
    const text = api.text();
    words = wordCount(text);
    await write({
      id: current.id,
      title,
      kind,
      content: api.html(),
      text,
      private: isPrivate,
      ownerId: current.ownerId,
      // The writer's name as the church knows it (it may have loaded after the document was made).
      ownerName: current.ownerId === uid ? name.slice(0, 120) || current.ownerName : current.ownerName,
    });
    dirty = false;
    // A version every 15 minutes of writing, so earlier wording can come back.
    if (Date.now() - lastVersion > 15 * 60_000) await saveVersion();
  }
  async function saveVersion(v?: { title: string; content: string; words: number }, byName = name) {
    if (!current || !api) return;
    lastVersion = Date.now();
    const sync = await syncFor(uid);
    await sync.submit({
      path: `workDocs/${current.id}/versions/${Date.now().toString(36)}${crypto.randomUUID().slice(0, 4)}`,
      data: {
        title: (v?.title ?? title).slice(0, 200) || 'Untitled',
        content: (v?.content ?? api.html()).slice(0, 900000),
        words: v?.words ?? words,
        byName: byName.slice(0, 120) || null,
      },
      byFields: ['by'],
      stamp: ['at'],
      label: `Version of ${title}`,
    });
  }
  async function showVersions() {
    if (!current) return;
    versionStop?.();
    const db = await getDb();
    versionStop = onSnapshot(
      query(collection(db, `workDocs/${current.id}/versions`), orderBy('at', 'desc')),
      (snap) =>
        (versions = snap.docs.map((d) => ({
          id: d.id,
          title: String(d.get('title') ?? ''),
          content: String(d.get('content') ?? ''),
          words: Number(d.get('words') ?? 0),
          byName: (d.get('byName') as string | null) ?? null,
          at: (d.get('at')?.toMillis?.() as number | undefined) ?? Date.now(),
        }))),
      () => (versions = []),
    );
  }
  async function bringBack(v: Version) {
    await saveVersion();
    api?.set(v.content);
    title = v.title;
    preview = null;
    versions = null;
    changed();
    toast = 'Brought back; the copy before is kept in Versions.';
    setTimeout(() => (toast = ''), 3000);
  }
  function close() {
    if (timer) {
      clearTimeout(timer);
      void save();
    }
    versionStop?.();
    loadedFor = '';
    show(null);
  }
  async function remove() {
    if (!current) return;
    if (!sureDelete) return void (sureDelete = true);
    await deleteDoc(doc(await getDb(), 'workDocs', current.id));
    close();
  }

  /** Word opens a web page saved as .doc, with its headings, lists and tables. */
  function downloadWord() {
    if (!api) return;
    const safe = title.replace(/[^\w\- ]+/g, '').trim() || 'document';
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${safe}</title><style>body{font-family:Georgia,serif;font-size:12pt;line-height:1.5}h2{color:#1A56A8}blockquote{border-left:3pt solid #1A56A8;padding-left:8pt;margin-left:0}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4pt}</style></head><body>${api.html()}</body></html>`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿', html], { type: 'application/msword' }));
    a.download = `${safe}.doc`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
</script>

{#if current}
  <section class="open" aria-label="Document">
    <div class="bar no-print">
      <button class="btn" onclick={close}>‹ Workspace</button>
      <span class="state" role="status">
        {saving === 'saving' ? 'Saving…' : saving === 'waiting' ? 'Saved on this phone · sends when online' : '✓ Saved'}
      </span>
      <span class="grow"></span>
      <button class="btn small" onclick={() => void saveVersion().then(() => (notice = 'Version saved.'))}>
        Save version
      </button>
      <button class="btn small" onclick={showVersions}>Versions</button>
      <button class="btn small" onclick={() => window.print()}>🖨 Print / PDF</button>
      <button class="btn small" onclick={downloadWord}>⬇ Word</button>
    </div>
    <div class="meta no-print">
      <input class="title" bind:value={title} oninput={changed} aria-label="Title" maxlength="200" />
      <select bind:value={kind} onchange={changed} aria-label="Kind">
        {#each Object.entries(DOC_KINDS) as [k, label] (k)}<option value={k}>{label}</option>{/each}
      </select>
      {#if current.ownerId === uid}
        <label class="check">
          <input type="checkbox" bind:checked={isPrivate} onchange={changed} /> Only me
        </label>
      {:else}
        <span class="muted">By {current.ownerName ?? 'an Elder'}</span>
      {/if}
    </div>
    {#if notice}<p class="notice no-print">{notice}</p>{/if}
    <DocEditor
      content={current.content}
      onchange={(_, text) => {
        words = wordCount(text);
        changed();
      }}
      onready={(a) => (api = a)}
    />
    <p class="muted no-print">
      {words} words · about {preachMinutes(words)} min to preach · {isPrivate
        ? 'Only you can see this.'
        : 'Shared with the Elders.'}
      Last saved {when(current.updatedAt)}{current.updatedByName ? ` by ${current.updatedByName}` : ''}.
      {#if current.ownerId === uid}
        <button class="link danger" onclick={remove}>
          {sureDelete ? 'Tap again to delete it for good' : 'Delete'}
        </button>
      {/if}
    </p>
  </section>
{:else}
  <section class="list" aria-label="Elders' workspace">
    <div class="bar">
      <input type="search" bind:value={q} placeholder="Search sermons and studies…" aria-label="Search the workspace" />
      <select bind:value={kindFilter} aria-label="Kind">
        <option value="">All</option>
        {#each Object.entries(DOC_KINDS) as [k, label] (k)}<option value={k}>{label}</option>{/each}
      </select>
      <button class="btn btn-primary" onclick={() => (creating = true)}>+ New</button>
    </div>
    <p class="muted">For Elders: prepare sermons, Bible studies and lessons. Saved as you type, even offline.</p>
    {#if !ready}
      <p class="muted" aria-busy="true">Opening…</p>
    {:else if !shown.length}
      <p class="muted">
        {q || kindFilter ? 'Nothing found.' : 'Nothing written yet. Tap “+ New” to start a sermon or study.'}
      </p>
    {/if}
    {#each shown as d (d.id)}
      <button class="doc" onclick={() => show(d.id)} data-testid="work-doc">
        <b>{DOC_KINDS[d.kind].split(' ')[0]} {d.title}</b>
        <span class="muted">
          {d.words} words · {when(d.updatedAt)}{d.updatedByName ? ` · ${d.updatedByName}` : ''}{d.private
            ? ' · 🔒 only you'
            : ''}
        </span>
      </button>
    {/each}
  </section>
{/if}

{#if creating}
  <Modal title="New document" onclose={() => (creating = false)}>
    <div class="form">
      <fieldset class="kinds">
        <legend>What are you preparing?</legend>
        {#each Object.entries(DOC_KINDS) as [k, label] (k)}
          <label class="check"><input type="radio" name="kind" value={k} bind:group={newKind} /> {label}</label>
        {/each}
      </fieldset>
      <p class="muted">It starts with an outline to fill in.</p>
      <div class="actions">
        <button type="button" class="btn" onclick={() => (creating = false)}>Cancel</button>
        <button class="btn btn-primary" onclick={create}>Start writing</button>
      </div>
    </div>
  </Modal>
{/if}

{#if versions}
  <Modal title="Versions" onclose={() => (versions = null)}>
    {#if !versions.length}
      <p class="muted">No versions yet. Versions are kept every 15 minutes of writing, or when you tap Save version.</p>
    {/if}
    <ul class="versions">
      {#each versions as v (v.id)}
        <li>
          <span>{when(v.at)} · {v.words} words{v.byName ? ` · ${v.byName}` : ''}</span>
          <button class="btn small" onclick={() => (preview = v)}>View</button>
        </li>
      {/each}
    </ul>
  </Modal>
{/if}

{#if preview}
  <Modal title="Version of {when(preview.at)}" onclose={() => (preview = null)}>
    <DocEditor content={preview.content} editable={false} />
    <div class="actions">
      <button class="btn" onclick={() => (preview = null)}>Close</button>
      <button class="btn btn-primary" onclick={() => bringBack(preview!)}>Bring this back</button>
    </div>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .list,
  .open {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: minmax(0, 1fr);
  }
  .bar,
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .bar input[type='search'] {
    flex: 1 1 12rem;
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  select {
    min-height: var(--tap);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    padding: 0 0.5rem;
  }
  .title {
    flex: 1 1 14rem;
    min-height: var(--tap);
    font-size: var(--text-lg);
    font-weight: 700;
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .grow {
    flex: 1;
  }
  .state {
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
  .doc {
    display: grid;
    gap: 0.15rem;
    text-align: left;
    padding: 0.7rem 1rem;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    color: inherit;
    cursor: pointer;
  }
  .check {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    min-height: var(--tap);
  }
  .kinds {
    display: grid;
    border: 0;
    padding: 0;
  }
  .versions {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .versions li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0;
    border-top: 1px solid var(--c-border);
  }
  .notice {
    margin: 0;
    padding: 0.4rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-accent);
  }
  .small {
    min-height: 40px;
    padding: 0 0.8rem;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0;
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    cursor: pointer;
  }
  .danger {
    color: var(--c-bad);
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 40;
    padding: 0.6rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
  @media print {
    .no-print {
      display: none !important;
    }
  }
</style>
