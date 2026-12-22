<script lang="ts">
  /** A page or list with nothing in it yet: what it is for, and the one thing to do. */
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import type { IconName } from '../../shared/icons';
  let { icon, title, children }: { icon: IconName; title: string; children?: Snippet } = $props();
</script>

<div class="empty-state" data-testid="empty">
  <span class="ico"><Icon name={icon} size={30} /></span>
  <b>{title}</b>
  {#if children}{@render children()}{/if}
</div>
