<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  import type { IconName } from '../../../shared/icons';
  import { onDestroy } from 'svelte';
  import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { churchDate } from '../../../shared/attendance';
  import { readingRefs, type Ref } from '../../../shared/bible';
  import { searchNotes, type SermonNote } from '../../../shared/library';
  import { isElder, isLeader, type Role } from '../../../shared/roles';

  import Media from './Media.svelte';
  import StudyReader from '../../lib/StudyReader.svelte';
  import { hasStudy, studyOf } from '../../../shared/study';
  import Devotions from './Devotions.svelte';

  let {
    uid,
    roles,
    onbible,
    name = '',
  }: { uid: string; roles: Role[]; onbible: (r: Ref) => void; name?: string } = $props();
  type View = 'notes' | 'devotions' | 'recording' | 'video' | 'document' | 'workspace';
  const VIEWS: [View, string, IconName][] = [
    ['notes', 'Notes', 'notes'],
    ['devotions', 'Devotions', 'care'],
    ['recording', 'Recordings', 'radio'],
    ['video', 'Videos', 'video'],
    ['document', 'Documents', 'file'],
  ];
  // Everyone's own writing; for Elders, also the writing shared with them.
  const views = $derived([
    ...VIEWS,
    (isElder(roles) ? ['workspace', 'Workspace', 'folder'] : ['workspace', 'My writing', 'writing']) as [
      View,
      string,
      IconName,
    ],
  ]);
  // Home's "Devotions this month" opens the Devotions tab.
  const asked = sessionStorage.getItem('hmmi:library-view');
  sessionStorage.removeItem('hmmi:library-view');
  let view = $state<View>([...VIEWS, ['workspace']].some(([v]) => v === asked) ? (asked as View) : 'notes');

  const today = churchDate(Date.now());
  let notes = $state<SermonNote[]>([]);
  let ready = $state(false);
  let q = $state('');
  let open = $state('');
  let shown = $state(30);
  let reading = $state<SermonNote | null>(null);
  let stop: Unsubscribe | null = null;

  const found = $derived(searchNotes(notes, q, today));
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const long = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  const lines = (t: string | null) =>
    (t ?? '')
      .split(/\n|(?:^|\s)•\s*/)
      .map((x) => x.trim())
      .filter(Boolean);

  async function start() {
    const db = await getDb();
    // Members read notes not kept for leaders (the rules insist the query says so).
    const qy = isLeader(roles)
      ? collection(db, 'serviceNotes')
      : query(collection(db, 'serviceNotes'), where('leadersOnly', '==', false));
    stop = onSnapshot(
      qy,
      (snap) => {
        notes = snap.docs.map((d) => ({
          id: d.id,
          date: String(d.get('date') ?? ''),
          service: String(d.get('service') ?? ''),
          sermonTitle: s(d.get('sermonTitle')),
          preacher: s(d.get('preacher')),
          readings: s(d.get('readings')),
          bigIdea: s(d.get('bigIdea')),
          takeaways: s(d.get('takeaways')),
          prayerPoints: s(d.get('prayerPoints')),
          notes: s(d.get('notes')),
          leadersOnly: d.get('leadersOnly') === true,
        }));
        ready = true;
      },
      () => (ready = true),
    );
  }
  void start();
  onDestroy(() => stop?.());
</script>

<section class="library" aria-labelledby="lib-title">
  <h2 id="lib-title" class="visually-hidden">Library</h2>
  <div class="views" role="tablist" aria-label="Library">
    {#each views as [v, label, icon] (v)}
      <button role="tab" aria-selected={view === v} class:on={view === v} onclick={() => (view = v)}>
        <Icon name={icon} size={18} />
        {label}
      </button>
    {/each}
  </div>
  {#if view === 'workspace'}
    <!-- The editor loads only when someone opens their writing. -->
    {#await import('./Workspace.svelte') then { default: Workspace }}
      <Workspace {uid} {name} elder={isElder(roles)} />
    {/await}
  {:else if view === 'devotions'}
    <Devotions {uid} {roles} {onbible} />
  {:else if view !== 'notes'}
    {#key view}<Media kind={view} {uid} {roles} />{/key}
  {:else}
    <input
      type="search"
      bind:value={q}
      oninput={() => (shown = 30)}
      placeholder="Search a sermon, preacher, reading or date…"
      aria-label="Search sermon notes"
    />
    {#if !ready}
      <p class="muted" aria-busy="true">Opening the notes…</p>
    {:else if !found.length}
      <p class="muted">{q ? `Nothing found for “${q}”.` : 'No sermon notes yet.'}</p>
    {:else}
      <p class="muted">{found.length} service{found.length === 1 ? '' : 's'}</p>
    {/if}
    {#each found.slice(0, shown) as n (n.id)}
      <article class="note" data-testid="sermon-note">
        <button class="head" onclick={() => (open = open === n.id ? '' : n.id)} aria-expanded={open === n.id}>
          <span class="date">{long(n.date)} · {n.service}</span>
          <span class="title">{n.sermonTitle ? `“${n.sermonTitle}”` : 'Notes'}</span>
          {#if n.preacher}<span class="muted">{n.preacher}</span>{/if}
          {#if n.leadersOnly}<span class="tag">Leaders only</span>{/if}
        </button>
        {#if open === n.id}
          <div class="body">
            {#if n.bigIdea}<p class="idea">{n.bigIdea}</p>{/if}
            {#if n.readings}
              <p class="readings">
                <b>Readings:</b>
                {#each readingRefs(n.readings) as r, i (i)}
                  {#if r.ref}
                    <button class="link" onclick={() => onbible(r.ref!)} aria-label="Read {r.label}">
                      <Icon name="bible" size={16} />
                      {r.label}
                    </button>
                  {:else}<span>{r.label}</span>{/if}
                {/each}
              </p>
            {/if}
            {#if n.prayerPoints}
              <p><b>Prayer points</b></p>
              <ul>
                {#each lines(n.prayerPoints) as l, i (i)}<li>{l}</li>{/each}
              </ul>
            {/if}
            {#if hasStudy(n)}
              <p class="study">
                <button class="btn small btn-primary" onclick={() => (reading = n)}>
                  <Icon name="notes" size={18} /> Read the study
                </button>
                <span class="muted">{studyOf(n).minutes} min read</span>
              </p>
            {/if}
          </div>
        {/if}
      </article>
    {/each}
    {#if found.length > shown}
      <button class="btn" onclick={() => (shown += 30)}>Show more</button>
    {/if}
  {/if}
</section>

{#if reading}
  <StudyReader note={reading} {onbible} onclose={() => (reading = null)} />
{/if}

<style>
  .idea {
    margin: 0 0 0.5rem;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-accent);
    font-family: var(--font-hymn);
  }
  .study {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
  }
  .library {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.6rem;
  }
  .views {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .views button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    white-space: nowrap;
    min-height: var(--tap);
    border: 0;
    background: var(--c-surface);
    color: var(--c-muted);
    font-weight: 600;
  }
  .views button.on {
    background: var(--c-brand);
    color: var(--c-brand-ink);
  }
  input[type='search'] {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .note {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .head {
    display: grid;
    gap: 0.15rem;
    width: 100%;
    padding: 0.7rem 1rem;
    border: 0;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .date {
    color: var(--c-brand);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .title {
    font-size: var(--text-lg);
    font-style: italic;
  }
  .tag {
    justify-self: start;
    font-size: var(--text-sm);
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: var(--c-accent);
  }
  .body {
    border-top: 1px solid var(--c-border);
    padding: 0.5rem 1rem 0.75rem;
  }
  .body p {
    margin: 0.3rem 0;
  }
  .readings {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
  }
  .link {
    min-height: 36px;
    padding: 0 0.25rem;
    border: 0;
    background: none;
    color: var(--c-brand);
    font-weight: 600;
    text-decoration: underline;
    cursor: pointer;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0;
  }
</style>
