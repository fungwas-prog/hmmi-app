<script lang="ts">
  /** A person's initials in a circle, in a colour that is always the same for that name. */
  import { initials, hueOf } from '../../shared/avatar';
  let { name, size = 40 }: { name: string; size?: number } = $props();
</script>

<span class="avatar" style="--hue:{hueOf(name)};--av:{size}px" aria-hidden="true">{initials(name)}</span>
