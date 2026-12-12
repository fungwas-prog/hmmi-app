<script lang="ts">
  import Bible from './Bible.svelte';

  let { open = null }: { open?: { book: number; chapter: number; verse?: number } | null } = $props();
</script>

{#key open}<Bible {open} />{/key}
