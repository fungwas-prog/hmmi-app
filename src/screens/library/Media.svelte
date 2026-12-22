<script lang="ts">
  import Loading from '../../lib/Loading.svelte';
  import Empty from '../../lib/Empty.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { onDestroy } from 'svelte';
  import { collection, deleteDoc, doc, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
  import { getDb, getFiles } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { churchDate, DEFAULT_MEETINGS } from '../../../shared/attendance';
  import { isElder, isLeader, type Role } from '../../../shared/roles';
  import { isVideoLink, videoEmbed } from '../../../shared/library';

  let { kind, uid, roles }: { kind: 'recording' | 'document' | 'video'; uid: string; roles: Role[] } = $props();

  interface Item {
    id: string;
    title: string;
    date: string;
    service: string | null;
    speaker: string | null;
    description: string | null;
    path: string;
    url: string | null;
    size: number;
    contentType: string;
    leadersOnly: boolean;
  }

  const today = churchDate(Date.now());
  const WORD = { recording: 'recording', document: 'document', video: 'video' } as const;
  const ICON = { recording: 'radio', document: 'file', video: 'video' } as const;
  const elder = $derived(isElder(roles));
  let items = $state<Item[]>([]);
  let ready = $state(false);
  let q = $state('');
  let urls = $state<Record<string, string>>({});
  let adding = $state(false);
  let sure = $state('');
  let toast = $state('');
  let stop: Unsubscribe | null = null;

  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const shown = $derived(
    items
      .filter((i) => {
        const w = q.toLowerCase().split(/\s+/).filter(Boolean);
        const text = [i.title, i.speaker, i.service, i.description, i.date].join(' ').toLowerCase();
        return w.every((x) => text.includes(x));
      })
      .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title)),
  );
  const mb = (n: number) =>
    n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  const long = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });

  async function start() {
    const db = await getDb();
    const col = collection(db, 'libraryItems');
    // Members read items not kept for leaders (the rules insist the query says so).
    const base = isLeader(roles)
      ? query(col, where('kind', '==', kind))
      : query(col, where('kind', '==', kind), where('leadersOnly', '==', false));
    stop = onSnapshot(
      base,
      (snap) => {
        items = snap.docs.map((d) => ({
          id: d.id,
          title: String(d.get('title') ?? ''),
          date: String(d.get('date') ?? ''),
          service: s(d.get('service')),
          speaker: s(d.get('speaker')),
          description: s(d.get('description')),
          path: String(d.get('path') ?? ''),
          url: s(d.get('url')),
          size: Number(d.get('size') ?? 0),
          contentType: String(d.get('contentType') ?? ''),
          leadersOnly: d.get('leadersOnly') === true,
        }));
        ready = true;
      },
      () => (ready = true),
    );
  }
  void start();
  onDestroy(() => stop?.());

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 3000);
  }

  /** The file's address, fetched when someone opens it (needs the internet). */
  async function open(i: Item) {
    if (urls[i.id]) return urls[i.id];
    try {
      const { getDownloadURL, ref } = await import('firebase/storage');
      const url = await getDownloadURL(ref(await getFiles(), i.path));
      urls = { ...urls, [i.id]: url };
      return url;
    } catch {
      say(navigator.onLine ? 'Could not open the file.' : 'Connect to the internet to open this.');
      return null;
    }
  }
  async function openDocument(i: Item) {
    const w = window.open('', '_blank');
    const url = await open(i);
    if (url && w) w.location.href = url;
    else w?.close();
  }

  async function remove(i: Item) {
    if (sure !== i.id) {
      sure = i.id;
      return say('Tap Remove again to delete it for everyone');
    }
    sure = '';
    if (i.path) {
      const { deleteObject, ref } = await import('firebase/storage');
      await deleteObject(ref(await getFiles(), i.path)).catch(() => {});
    }
    await deleteDoc(doc(await getDb(), 'libraryItems', i.id));
    say('Removed');
  }

  // ---- Upload (Elders) ----
  let file = $state<File | null>(null);
  let f = $state({ title: '', date: today, service: '', speaker: '', description: '', leadersOnly: false });
  let progress = $state<number | null>(null);
  let error = $state('');
  let link = $state('');
  let watching = $state('');
  const accept = $derived(kind === 'recording' ? 'audio/*' : '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,image/*');
  const limit = $derived(kind === 'recording' ? 300 : 30);

  function openAdd() {
    file = null;
    f = {
      title: '',
      date: today,
      service: kind === 'recording' ? 'Sabbath Service' : '',
      speaker: '',
      description: '',
      leadersOnly: false,
    };
    progress = null;
    error = '';
    link = '';
    adding = true;
  }
  function pick(e: Event) {
    file = (e.currentTarget as HTMLInputElement).files?.[0] ?? null;
    if (file && !f.title) f.title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  }
  async function addLink() {
    if (!isVideoLink(link)) return void (error = 'Paste a YouTube, Facebook or Google Drive link');
    if (!f.title.trim()) return void (error = 'Give it a title');
    const sync = await syncFor(uid);
    await sync.submit({
      path: `libraryItems/${crypto.randomUUID().slice(0, 12)}`,
      data: {
        kind: 'video',
        title: f.title.trim().slice(0, 200),
        date: f.date,
        service: f.service.trim() || null,
        speaker: f.speaker.trim() || null,
        description: f.description.trim() || null,
        url: link.trim().slice(0, 500),
        leadersOnly: f.leadersOnly,
      },
      byFields: ['uploadedBy'],
      stamp: ['uploadedAt'],
      label: `Library video: ${f.title.trim()}`,
    });
    adding = false;
    say('Added');
  }

  async function upload(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (kind === 'video') return addLink();
    if (!file) return void (error = 'Choose the file');
    if (!f.title.trim()) return void (error = 'Give it a title');
    if (file.size >= limit * 1024 * 1024) return void (error = `The file is over ${limit} MB`);
    if (!navigator.onLine) return void (error = 'Uploading needs the internet');
    const id = crypto.randomUUID().slice(0, 12);
    const name = file.name.replace(/[^\w.\- ]+/g, '_').slice(-120);
    const path = `library/${id}/${name}`;
    const contentType = file.type || (kind === 'recording' ? 'audio/mpeg' : 'application/octet-stream');
    try {
      const { ref, uploadBytesResumable } = await import('firebase/storage');
      const task = uploadBytesResumable(ref(await getFiles(), path), file, { contentType });
      progress = 0;
      await new Promise<void>((ok, fail) =>
        task.on(
          'state_changed',
          (s) => (progress = Math.round((s.bytesTransferred / s.totalBytes) * 100)),
          fail,
          () => ok(),
        ),
      );
      const sync = await syncFor(uid);
      await sync.submit({
        path: `libraryItems/${id}`,
        data: {
          kind,
          title: f.title.trim().slice(0, 200),
          date: f.date,
          service: f.service.trim() || null,
          speaker: f.speaker.trim() || null,
          description: f.description.trim() || null,
          path,
          size: file.size,
          contentType,
          leadersOnly: f.leadersOnly,
        },
        byFields: ['uploadedBy'],
        stamp: ['uploadedAt'],
        label: `Library: ${f.title.trim()}`,
      });
      adding = false;
      say('Uploaded');
    } catch (err) {
      progress = null;
      error = `Could not upload: ${(err as Error).message}`;
    }
  }
</script>

<div class="media">
  <div class="bar">
    <!-- (Nothing to search yet: the box waits until there is.) -->
    {#if items.length}
      <input type="search" bind:value={q} placeholder={`Search ${WORD[kind]}s…`} aria-label={`Search ${WORD[kind]}s`} />
    {/if}
    {#if elder}
      <button class="btn btn-primary" onclick={openAdd}>
        {kind === 'video' ? '+ Add video link' : `+ Upload ${WORD[kind]}`}
      </button>
    {/if}
  </div>
  {#if !ready}
    <Loading label="Opening…" />
  {:else if !shown.length}
    {#if q}
      <p class="muted">Nothing found for “{q}”.</p>
    {:else}
      <Empty icon="library" title="No {WORD[kind]}s yet" />
    {/if}
  {/if}
  {#each shown as i (i.id)}
    <article class="item" data-testid="library-item">
      <div class="top">
        <b><Icon name={ICON[kind]} size={18} /> {i.title}</b>
        {#if i.leadersOnly}<span class="tag">Leaders only</span>{/if}
      </div>
      <p class="muted">
        {[long(i.date), i.service, i.speaker, i.url ? '' : mb(i.size)].filter(Boolean).join(' · ')}
      </p>
      {#if i.description}<p>{i.description}</p>{/if}
      <div class="acts">
        {#if kind === 'video' && i.url}
          {@const embed = videoEmbed(i.url)}
          {#if embed && watching === i.id}
            <iframe
              class="player"
              src={embed}
              title={i.title}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowfullscreen
            ></iframe>
          {:else if embed}
            <button class="btn small" onclick={() => (watching = i.id)}>▶ Watch</button>
          {/if}
          <a class="btn small" href={i.url} target="_blank" rel="noopener">Open link ↗</a>
        {:else if kind === 'recording'}
          {#if urls[i.id]}
            <audio controls preload="none" src={urls[i.id]}></audio>
          {:else}
            <button class="btn small" onclick={() => open(i)}>▶ Listen</button>
          {/if}
        {:else}
          <button class="btn small" onclick={() => openDocument(i)}>Open</button>
        {/if}
        {#if elder}
          <button class="btn small no" onclick={() => remove(i)}>{sure === i.id ? 'Sure? Remove' : 'Remove'}</button>
        {/if}
      </div>
    </article>
  {/each}
</div>

{#if adding}
  <Modal title={kind === 'video' ? 'Add a video link' : `Upload a ${WORD[kind]}`} onclose={() => (adding = false)}>
    <form class="form" onsubmit={upload}>
      {#if kind === 'video'}
        <label class="stack">
          Link (YouTube, Facebook or Google Drive)
          <input type="url" bind:value={link} placeholder="Paste the link here" autocomplete="off" />
        </label>
      {:else}
        <label class="stack">
          File (up to {limit} MB)
          <input type="file" {accept} onchange={pick} />
        </label>
      {/if}
      <label class="stack">Title <input bind:value={f.title} maxlength="200" autocomplete="off" /></label>
      <div class="grid">
        <label>Date <input type="date" bind:value={f.date} max={today} required /></label>
        <label>
          Service
          <input bind:value={f.service} list="lib-services" maxlength="60" autocomplete="off" />
        </label>
        <datalist id="lib-services">
          {#each DEFAULT_MEETINGS as m (m.slug)}<option value={m.name}></option>{/each}
        </datalist>
        {#if kind !== 'document'}
          <label>Preacher / speaker <input bind:value={f.speaker} maxlength="120" autocomplete="off" /></label>
        {/if}
      </div>
      <label class="stack">Description <input bind:value={f.description} maxlength="1000" autocomplete="off" /></label>
      <label class="check"><input type="checkbox" bind:checked={f.leadersOnly} /> For leaders only</label>
      {#if progress !== null}
        <progress max="100" value={progress} aria-label="Uploading"></progress>
        <p class="muted">Uploading… {progress}%. Keep this page open until it finishes.</p>
      {/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (adding = false)}>Cancel</button>
        <button class="btn btn-primary" disabled={progress !== null}>{kind === 'video' ? 'Add' : 'Upload'}</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .media {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.6rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .bar input {
    flex: 1 1 14rem;
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .item {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.7rem 1rem;
  }
  .item p {
    margin: 0.2rem 0;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .tag {
    font-size: var(--text-sm);
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: var(--c-accent);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin-top: 0.4rem;
  }
  .player {
    width: 100%;
    aspect-ratio: 16 / 9;
    border: 0;
    border-radius: var(--radius);
    background: #000;
  }
  a.small {
    text-decoration: none;
    color: inherit;
    display: inline-flex;
    align-items: center;
  }
  audio {
    width: min(100%, 26rem);
  }
  .small {
    min-height: 40px;
    padding: 0 0.9rem;
  }
  .no {
    color: var(--c-bad);
  }
  progress {
    width: 100%;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--tap);
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0;
  }
  .error {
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
</style>
