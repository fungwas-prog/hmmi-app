<script lang="ts">
  /** A line of text in which a hymn number ("Hymn 214") opens that hymn. */
  import { linkHymns } from '../../shared/hymns';

  let { text }: { text: string } = $props();
  const pieces = $derived(linkHymns(text));
  function open(n: number, book?: string) {
    // The app's shell opens Hymns at that number (in the book named, else the one in use).
    window.dispatchEvent(new CustomEvent('hmmi:hymn', { detail: { n, book } }));
  }
</script>

{#each pieces as p, i (i)}{#if p.hymn}<a
      class="hymn"
      href="#hymns"
      aria-label="Open {p.text}"
      onclick={(e) => {
        e.preventDefault();
        open(p.hymn!, p.book);
      }}
    >
      {p.text}
    </a>{:else}{p.text}{/if}{/each}

<style>
  .hymn {
    color: var(--c-brand);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  @media print {
    .hymn {
      color: inherit;
      text-decoration: none;
    }
  }
</style>
