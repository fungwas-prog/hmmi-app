<script lang="ts">
  /**
   * A name: someone on the roll (chosen from the list as you type) or any name typed in
   * (a guest, a supplier). Saved when you leave the box or press Enter.
   */
  import { normName } from '../../../shared/cards';

  let {
    id,
    value = '',
    roll,
    placeholder = 'Start typing a name…',
    label,
    disabled = false,
    clearOnPick = false,
    onpick,
  }: {
    id: string;
    value?: string;
    roll: Map<string, { name: string; phone: string | null }>;
    placeholder?: string;
    label?: string;
    disabled?: boolean;
    clearOnPick?: boolean;
    onpick: (name: string, personId: string | null) => void;
  } = $props();

  // What is typed, starting from (and following) the saved name.
  let text = $derived(value);
  const names = $derived(
    [...roll.entries()].filter(([, p]) => p.name).sort((a, b) => a[1].name.localeCompare(b[1].name)),
  );
  function pick() {
    const v = text.trim();
    if (v === value.trim()) return;
    const k = normName(v);
    const hit = k ? names.find(([, p]) => normName(p.name) === k) : undefined;
    onpick(hit ? hit[1].name : v, hit ? hit[0] : null);
    if (clearOnPick) text = '';
  }
</script>

<input
  {id}
  type="text"
  list="{id}-roll"
  bind:value={text}
  {placeholder}
  {disabled}
  aria-label={label}
  autocomplete="off"
  maxlength="120"
  onchange={pick}
  onkeydown={(e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      pick();
    }
  }}
/>
<datalist id="{id}-roll">
  {#each names as [pid, p] (pid)}<option value={p.name}></option>{/each}
</datalist>
