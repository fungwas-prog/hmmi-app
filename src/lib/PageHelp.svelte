<script lang="ts">
  /** The “?” in the header: help for the page open now, from the user guide. */
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import HelpVideo from './HelpVideo.svelte';
  import { pageHelp } from '../../shared/guide';
  import type { Role, Tab } from '../../shared/roles';

  let {
    tab,
    title,
    roles,
    onclose,
    onguide,
  }: { tab: Tab; title: string; roles: Role[]; onclose: () => void; onguide: () => void } = $props();
  const topics = $derived(pageHelp(tab, roles));
</script>

<Modal title="Help: {title}" {onclose}>
  <div class="help" data-testid="page-help">
    {#each topics as t (t.id)}
      <section>
        {#if topics.length > 1}<h3><Icon name={t.icon} size={20} /> {t.title}</h3>{/if}
        {#if t.video}<HelpVideo video={t.video} />{/if}
        <ol>
          {#each t.steps as s, i (i)}<li>{s}</li>{/each}
        </ol>
        {#each t.tips ?? [] as tip, i (i)}<p class="tip"><Icon name="tip" size={16} /> {tip}</p>{/each}
      </section>
    {/each}
    <button class="btn" onclick={onguide}><Icon name="guide" size={18} /> The whole guide</button>
  </div>
</Modal>

<style>
  .help {
    display: grid;
    gap: 0.75rem;
  }
  h3 {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    margin: 0 0 0.25rem;
    font-size: var(--text-md, 1rem);
  }
  ol {
    margin: 0;
    padding-left: 1.3rem;
    display: grid;
    gap: 0.45rem;
    line-height: 1.45;
  }
  .tip {
    display: flex;
    gap: 0.35rem;
    margin: 0.4rem 0 0;
    padding: 0.45rem 0.6rem;
    border-radius: var(--radius);
    background: var(--c-accent);
    font-size: var(--text-sm);
  }
  .btn {
    justify-self: start;
  }
</style>
