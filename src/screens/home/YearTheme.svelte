<script lang="ts">
  /**
   * The church's theme for the year, at the top of Home for everyone ("From Prison to
   * Palace"), with its scripture where one is given. An Admin sets it, here.
   */
  import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { listeners } from '../../lib/listeners';

  let { uid, admin, year }: { uid: string; admin: boolean; year: number } = $props();

  let theme = $state<{ year: number; text: string; verse: string } | null>(null);
  const stops = listeners();
  void getDb().then((db) =>
    stops.push(
      onSnapshot(
        doc(db, 'config', 'theme'),
        (s) =>
          (theme = s.exists()
            ? {
                year: Number(s.get('year')) || 0,
                text: String(s.get('text') ?? ''),
                verse: String(s.get('verse') ?? ''),
              }
            : null),
        () => {},
      ),
    ),
  );
  // (Last year's is not shown as this year's.)
  const now = $derived(theme && theme.year === year && theme.text ? theme : null);

  let editing = $state(false);
  let text = $state('');
  let verse = $state('');
  let said = $state('');
  function start() {
    text = now?.text ?? '';
    verse = now?.verse ?? '';
    said = '';
    editing = true;
  }
  async function save() {
    try {
      await setDoc(doc(await getDb(), 'config', 'theme'), {
        year,
        text: text.trim().slice(0, 120),
        verse: verse.trim().slice(0, 200),
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      editing = false;
    } catch {
      said = 'It could not be saved. Check the internet and try again.';
    }
  }
</script>

{#if editing}
  <form class="theme-form" onsubmit={(e) => (e.preventDefault(), save())}>
    <label>
      Theme for {year}
      <input bind:value={text} maxlength="120" placeholder="From Prison to Palace" />
    </label>
    <label>
      Its scripture (optional)
      <input bind:value={verse} maxlength="200" placeholder="Genesis 41:14" />
    </label>
    <div class="acts">
      <button type="button" class="btn small" onclick={() => (editing = false)}>Cancel</button>
      <button class="btn small btn-primary">Save theme</button>
    </div>
    {#if said}<p role="alert">{said}</p>{/if}
  </form>
{:else if now}
  <p class="theme" data-testid="year-theme">
    <span class="lbl">Theme for {year}</span>
    <strong>{now.text}</strong>
    {#if now.verse}<span class="verse">{now.verse}</span>{/if}
    {#if admin}<button type="button" class="change" onclick={start}>Change</button>{/if}
  </p>
{:else if admin}
  <p class="theme">
    <button type="button" class="change" onclick={start}>Set the theme for {year}</button>
  </p>
{/if}

<style>
  .theme {
    margin: 0.5rem 0 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.6rem;
  }
  .lbl {
    font-size: var(--text-sm);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    opacity: 0.85;
    flex-basis: 100%;
  }
  .theme strong {
    font-size: var(--text-lg);
    line-height: 1.25;
  }
  .verse {
    font-size: var(--text-sm);
    opacity: 0.9;
  }
  .change {
    border: 0;
    background: none;
    padding: 0;
    color: inherit;
    font: inherit;
    font-size: var(--text-sm);
    text-decoration: underline;
    cursor: pointer;
    min-height: var(--tap);
  }
  .theme-form {
    margin-top: 0.6rem;
    padding: 0.7rem;
    border-radius: var(--radius);
    background: var(--c-surface);
    color: var(--c-text);
    display: grid;
    gap: 0.5rem;
  }
  .theme-form label {
    display: grid;
    gap: 0.2rem;
    font-weight: 600;
    font-size: var(--text-sm);
  }
  .theme-form input {
    min-height: var(--tap);
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    font-weight: 400;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
