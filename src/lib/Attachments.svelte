<script lang="ts">
  import Icon from './Icon.svelte';
  /**
   * Photos and PDFs kept with a record: a list under `collectionPath` in Firestore,
   * the files under `storagePrefix` in Cloud Storage. Pictures show as thumbnails;
   * tap one to open it full size. Adding needs the internet.
   */
  import { onDestroy } from 'svelte';
  import { collection, deleteDoc, doc, onSnapshot, type Unsubscribe } from 'firebase/firestore';
  import { getDb, getFiles } from './firebase';
  import { syncFor } from './sync/index.svelte';
  import { fileUrl, safeName, shrinkImage, upload } from './files';

  let {
    uid,
    collectionPath,
    storagePrefix,
    canAdd,
    canRemove = false,
    picturesOnly = false,
    labels = [],
    title = 'Photos and files',
  }: {
    uid: string;
    collectionPath: string;
    storagePrefix: string;
    canAdd: boolean;
    canRemove?: boolean;
    picturesOnly?: boolean;
    labels?: string[];
    title?: string;
  } = $props();

  interface Item {
    id: string;
    path: string;
    name: string;
    contentType: string;
    label: string | null;
    at: number;
  }

  let items = $state<Item[]>([]);
  let urls = $state<Record<string, string | null>>({});
  let progress = $state<number | null>(null);
  let label = $state('');
  let error = $state('');
  let input = $state<HTMLInputElement>();
  let stop: Unsubscribe | null = null;

  async function start() {
    const db = await getDb();
    stop = onSnapshot(
      collection(db, collectionPath),
      (snap) => {
        items = snap.docs
          .map((d) => ({
            id: d.id,
            path: String(d.get('path') ?? ''),
            name: String(d.get('name') ?? ''),
            contentType: String(d.get('contentType') ?? ''),
            label: (d.get('label') as string | null) ?? null,
            at: (d.get('at')?.toMillis?.() as number | undefined) ?? Date.now(),
          }))
          .sort((a, b) => a.at - b.at);
        for (const i of items)
          if (i.contentType.startsWith('image/') && !(i.id in urls))
            void fileUrl(i.path).then((u) => (urls = { ...urls, [i.id]: u }));
      },
      // Refused when the record itself has not reached the server yet (just made, or
      // still in the outbox): look again shortly.
      () => {
        if (gone) return;
        retry = setTimeout(() => void start(), 3000);
      },
    );
  }
  let gone = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  void start();
  onDestroy(() => {
    gone = true;
    if (retry) clearTimeout(retry);
    stop?.();
  });

  async function openFile(i: Item) {
    const w = window.open('', '_blank');
    const url = urls[i.id] ?? (await fileUrl(i.path));
    if (url && w) w.location.href = url;
    else {
      w?.close();
      error = navigator.onLine ? 'Could not open the file.' : 'Connect to the internet to open this.';
    }
  }

  async function add(e: Event) {
    const el = e.currentTarget as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    error = '';
    if (!navigator.onLine) return void (error = 'Adding a photo needs the internet.');
    const okType = picturesOnly ? file.type.startsWith('image/') : /^(image\/|application\/pdf$)/.test(file.type);
    if (!okType) return void (error = picturesOnly ? 'Choose a photo.' : 'Choose a photo or a PDF.');
    try {
      progress = 0;
      const blob = await shrinkImage(file);
      if (blob.size >= 15 * 1024 * 1024) throw new Error('the file is over 15 MB');
      const type = blob.type || file.type;
      const id = crypto.randomUUID().slice(0, 12);
      const name = safeName(file.name, type);
      const path = `${storagePrefix}/${id}-${name}`;
      await upload(path, blob.type ? blob : new Blob([blob], { type }), (p) => (progress = p));
      const sync = await syncFor(uid);
      await sync.submit({
        path: `${collectionPath}/${id}`,
        data: { path, name: file.name.slice(0, 120), contentType: type, size: blob.size, label: label || null },
        byFields: ['by'],
        stamp: ['at'],
        label: `${title}: ${file.name}`,
      });
      label = '';
    } catch (err) {
      error = `Could not add it: ${(err as Error).message}`;
    } finally {
      progress = null;
    }
  }

  async function remove(i: Item) {
    if (!confirm(`Remove ${i.name}?`)) return;
    const { deleteObject, ref } = await import('firebase/storage');
    await deleteObject(ref(await getFiles(), i.path)).catch(() => {});
    await deleteDoc(doc(await getDb(), collectionPath, i.id)).catch(() => (error = 'Could not remove it.'));
  }
</script>

<div class="files" aria-label={title} role="group">
  {#if items.length}
    <div class="grid">
      {#each items as i (i.id)}
        <figure data-testid="attachment">
          <button class="thumb" onclick={() => openFile(i)} aria-label="Open {i.label ?? i.name}">
            {#if i.contentType.startsWith('image/') && urls[i.id]}
              <img src={urls[i.id]} alt={i.label ?? i.name} loading="lazy" />
            {:else}
              <span class="icon"><Icon name={i.contentType === 'application/pdf' ? 'file' : 'image'} size={32} /></span>
            {/if}
          </button>
          <figcaption>
            {i.label ?? i.name}
            {#if canRemove}<button class="x" onclick={() => remove(i)} aria-label="Remove {i.name}">✕</button>{/if}
          </figcaption>
        </figure>
      {/each}
    </div>
  {/if}
  {#if canAdd}
    <div class="add">
      {#if labels.length}
        <select bind:value={label} aria-label="What it is">
          <option value="">What is it?</option>
          {#each labels as l (l)}<option>{l}</option>{/each}
        </select>
      {/if}
      <button class="btn small" type="button" onclick={() => input?.click()} disabled={progress !== null}>
        {#if progress !== null}Uploading… {progress}%{:else if picturesOnly}<Icon name="camera" size={18} /> Add photo{:else}<Icon
            name="attach"
            size={18}
          /> Add photo or PDF{/if}
      </button>
      <input
        bind:this={input}
        type="file"
        hidden
        accept={picturesOnly ? 'image/*' : 'image/*,application/pdf'}
        onchange={add}
        aria-label={picturesOnly ? 'Photo' : 'Photo or PDF'}
      />
    </div>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .files {
    display: grid;
    gap: 0.4rem;
    margin-top: 0.4rem;
  }
  .grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  figure {
    margin: 0;
    width: 6.5rem;
    font-size: var(--text-sm);
  }
  .thumb {
    width: 6.5rem;
    height: 6.5rem;
    padding: 0;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-bg);
    overflow: hidden;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .icon {
    font-size: 2rem;
  }
  figcaption {
    display: flex;
    gap: 0.2rem;
    align-items: start;
    overflow-wrap: anywhere;
    color: var(--c-muted);
  }
  .x {
    margin-left: auto;
    border: 0;
    background: none;
    color: var(--c-bad);
    min-width: 28px;
    min-height: 28px;
  }
  .add {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .add select {
    min-height: 40px;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .small {
    min-height: 40px;
    padding: 0 0.9rem;
  }
  .error {
    color: var(--c-bad);
    margin: 0;
  }
</style>
