<script lang="ts">
  import Icon from '../../lib/Icon.svelte';
  /** Home's "Today's word": the month's theme and today's reading, devotion and prayer points. */
  import { onDestroy } from 'svelte';
  import { doc, onSnapshot, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import Readings from '../../lib/Readings.svelte';
  import { churchDate } from '../../../shared/attendance';
  import type { Ref } from '../../../shared/bible';
  import type { Tab } from '../../../shared/roles';

  let { onbible, ongo }: { onbible: (r: Ref) => void; ongo: (t: Tab) => void } = $props();

  const today = churchDate(Date.now());
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  let day = $state<{
    scripture: string | null;
    title: string | null;
    body: string | null;
    prayer: string | null;
    author: string | null;
  } | null>(null);
  let theme = $state<{ title: string; scripture: string | null } | null>(null);
  let all = $state(false);
  const stops: Unsubscribe[] = [];

  void getDb().then((db) => {
    stops.push(
      onSnapshot(
        doc(db, 'devotions', today),
        (d) =>
          (day = d.exists()
            ? {
                scripture: s(d.get('scripture')),
                title: s(d.get('title')),
                body: s(d.get('body')),
                prayer: s(d.get('prayer')),
                author: s(d.get('author')),
              }
            : null),
        () => {},
      ),
      onSnapshot(
        doc(db, 'devotionThemes', today.slice(0, 7)),
        (d) => (theme = d.exists() ? { title: String(d.get('title') ?? ''), scripture: s(d.get('scripture')) } : null),
        () => {},
      ),
    );
  });
  onDestroy(() => stops.forEach((x) => x()));

  const clip = (t: string) => (t.length > 420 ? `${t.slice(0, 420).replace(/\s+\S*$/, '')}…` : t);
  function more() {
    sessionStorage.setItem('hmmi:library-view', 'devotions');
    ongo('library');
  }
</script>

{#if day || theme}
  <section class="panel word" aria-labelledby="word-title" data-testid="today-word">
    <h3 id="word-title"><Icon name="bible" size={20} /> Today's word</h3>
    {#if theme}
      <p class="theme">
        <span>Theme for the month</span>
        <b>{theme.title}</b>
        {#if theme.scripture}<Readings text={theme.scripture} {onbible} />{/if}
      </p>
    {/if}
    {#if day}
      {#if day.scripture}<p>Read: <Readings text={day.scripture} {onbible} /></p>{/if}
      {#if day.title}<p class="title">{day.title}</p>{/if}
      {#if day.body}
        <p class="body">
          {all ? day.body : clip(day.body)}
          {#if day.body.length > 420}
            <button class="link" onclick={() => (all = !all)}>{all ? 'less' : 'read more'}</button>
          {/if}
        </p>
      {/if}
      {#if day.prayer}<p><b>Prayer points</b></p>
        <p class="body">{day.prayer}</p>{/if}
      {#if day.author}<p class="by">By {day.author}</p>{/if}
    {/if}
    <button class="link" onclick={more}><Icon name="care" size={18} /> Devotions this month</button>
  </section>
{/if}

<style>
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.75rem 1rem;
  }
  h3 {
    margin: 0 0 0.5rem;
    font-size: var(--text-lg);
  }
  p {
    margin: 0.25rem 0;
  }
  .theme {
    border-left: 4px solid var(--c-brand);
    padding-left: 0.6rem;
    margin-bottom: 0.5rem;
  }
  .theme span {
    display: block;
    font-size: var(--text-sm);
    color: var(--c-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .theme b {
    display: block;
  }
  .by {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .title {
    font-weight: 700;
  }
  .body {
    white-space: pre-wrap;
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    padding: 0.3rem 0;
    cursor: pointer;
  }
</style>
