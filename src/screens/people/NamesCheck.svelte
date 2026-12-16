<script lang="ts">
  /**
   * Names to check: a form of respect alone ("Bana"), one name only ("Kalenga"), or
   * "Bana X" / "Bashi X" (the mother or father of X), each with who it might be.
   * Ushers open a record and give the full name; an Elder merges two records that are
   * one person. Nothing changes by itself.
   */
  import Modal from '../../lib/Modal.svelte';
  import type { RollEntry } from '../../lib/data/people.svelte';
  import type { NameCheck, CheckReason } from '../../../shared/duplicates';

  let {
    checks,
    elder,
    onopen,
    onmerge,
    onclose,
  }: {
    checks: NameCheck<RollEntry>[];
    elder: boolean;
    onopen: (p: RollEntry) => void;
    onmerge: (a: RollEntry, b: RollEntry) => void;
    onclose: () => void;
  } = $props();

  const LABEL: Record<CheckReason | 'all', string> = {
    all: 'All',
    'title-only': 'Title only',
    'one-name': 'One name',
    'parent-of': 'Bana / Bashi',
  };
  let show = $state<CheckReason | 'all'>('all');
  const list = $derived(show === 'all' ? checks : checks.filter((c) => c.reason === show));
  const count = (r: CheckReason) => checks.filter((c) => c.reason === r).length;
</script>

<Modal title="Names to check ({checks.length})" {onclose}>
  <p class="muted intro">
    Bana, Bashi, Br, Sr, Mrs and the like are forms of respect, not names. Open each one and give the person’s full name
    (“Bana Ruth” is the mother of a Ruth: her own name is needed).{elder
      ? ' If it is someone already on the roll, merge the two.'
      : ' If it is someone already on the roll, tell an Elder to merge them.'}
  </p>
  <div class="chips" role="group" aria-label="Show">
    {#each ['all', 'title-only', 'one-name', 'parent-of'] as const as k (k)}
      {#if k === 'all' || count(k)}
        <button class:on={show === k} aria-pressed={show === k} onclick={() => (show = k)}>
          {LABEL[k]}
          {k === 'all' ? checks.length : count(k)}
        </button>
      {/if}
    {/each}
  </div>
  <ul class="checks">
    {#each list as c (c.person.id)}
      <li data-testid="name-check">
        <div class="row">
          <button class="name" onclick={() => onopen(c.person)}>{c.person.name}</button>
          <span class="tag">{LABEL[c.reason]}</span>
        </div>
        <p class="muted note">{c.note}</p>
        {#if c.candidates.length}
          <div class="cands">
            {#each c.candidates.slice(0, 8) as x (x.id)}
              <span class="cand">
                <button class="link" onclick={() => onopen(x)}>{x.name}</button>
                {#if elder && c.reason !== 'parent-of'}
                  <button
                    class="btn small"
                    onclick={() => onmerge(c.person, x)}
                    aria-label="Same person: {c.person.name} and {x.name}"
                  >
                    Same person?
                  </button>
                {/if}
              </span>
            {/each}
          </div>
        {/if}
      </li>
    {/each}
  </ul>
</Modal>

<style>
  .intro {
    margin: 0 0 0.6rem;
    font-size: var(--text-sm);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-bottom: 0.5rem;
  }
  .chips button {
    min-height: 36px;
    padding: 0 0.75rem;
    border-radius: 999px;
    border: 1px solid var(--c-border);
    background: var(--c-surface);
    font-size: var(--text-sm);
  }
  .chips button.on {
    background: var(--c-brand);
    border-color: var(--c-brand);
    color: var(--c-brand-ink);
  }
  .checks {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .checks li {
    padding: 0.55rem 0;
    border-top: 1px solid var(--c-border);
  }
  .row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
  }
  .name {
    border: 0;
    background: none;
    padding: 0;
    min-height: 36px;
    font-weight: 700;
    color: var(--c-brand);
    text-align: left;
    cursor: pointer;
  }
  .tag {
    font-size: 0.75rem;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    background: var(--c-bg);
    color: var(--c-muted);
    border: 1px solid var(--c-border);
    flex: none;
  }
  .note {
    margin: 0.1rem 0 0.3rem;
    font-size: var(--text-sm);
  }
  .cands {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.75rem;
  }
  .cand {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    min-height: 36px;
    color: var(--c-text);
    text-decoration: underline;
    cursor: pointer;
  }
</style>
