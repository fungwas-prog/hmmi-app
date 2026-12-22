<script lang="ts">
  /** "+ Add card": a name (or a person, for a person card) and a type, guessed from the name. */
  import { CARD_TYPES, TYPE_KEYS, guessType, hasPeople, type CardType } from '../../../shared/cards';
  import NamePick from './NamePick.svelte';

  let {
    key,
    defType,
    into = '',
    roll,
    onadd,
  }: {
    key: string;
    defType: CardType;
    /** The card it goes in, said on the button where it is not plain. */
    into?: string;
    roll: Map<string, { name: string; phone: string | null }>;
    onadd: (title: string, type: CardType, personId: string | null) => void;
  } = $props();

  let adding = $state(false);
  let title = $state('');
  // svelte-ignore state_referenced_locally
  let type = $state<CardType>(defType);
  let touched = false;
  let personId = $state<string | null>(null);
  let error = $state('');
  const isPerson = $derived(!hasPeople(type));

  function start() {
    adding = true;
    title = '';
    personId = null;
    error = '';
    touched = false;
    type = defType;
    queueMicrotask(() => document.getElementById(`add-${key}`)?.focus());
  }
  function guess() {
    error = '';
    if (touched) return;
    const g = guessType(title);
    type = g && hasPeople(g) ? g : hasPeople(defType) ? defType : 'general';
  }
  function submit() {
    const v = title.trim();
    if (!v) return void (error = isPerson ? 'Choose or type the person’s name first' : 'Enter a card name first');
    onadd(v, type, isPerson ? personId : null);
    adding = false;
  }
</script>

<div class="addrow">
  {#if !adding}
    <button type="button" class="btn sm dashed addto" onclick={start}>
      <span>{into ? `+ Add to ${into}` : '+ Add card'}</span>
    </button>
  {:else}
    {#if isPerson}
      <NamePick
        id="add-{key}"
        {roll}
        label="Person"
        value={title}
        onpick={(n, pid) => {
          title = n;
          personId = pid;
        }}
      />
    {:else}
      <input
        id="add-{key}"
        type="text"
        bind:value={title}
        placeholder="Genset"
        aria-label="New card name"
        maxlength="200"
        oninput={guess}
        onkeydown={(e) => {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') adding = false;
        }}
      />
    {/if}
    <select bind:value={type} aria-label="Card type" onchange={() => (touched = true)}>
      {#each TYPE_KEYS as k (k)}<option value={k}>{CARD_TYPES[k].label}</option>{/each}
    </select>
    <button type="button" class="btn btn-primary sm" onclick={submit}>Add</button>
    <button type="button" class="btn sm" onclick={() => (adding = false)}>Cancel</button>
    {#if error}<div class="err" role="alert">{error}</div>{/if}
  {/if}
</div>
