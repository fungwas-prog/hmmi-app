<script lang="ts">
  /**
   * "Known as": how the church addresses someone (Bana Ruth, Bashi Joel, Sr Mirriam,
   * Mrs Kalenga), beside their own name. Bana / Bashi take the child's name.
   */
  import {
    ADDRESS_FORMS,
    ADDRESS_LABEL,
    knownAs,
    splitKnownAs,
    takesChild,
    type AddressForm,
  } from '../../../shared/people';

  let { value = $bindable('') }: { value: string } = $props();

  const start = splitKnownAs(value);
  let form = $state<AddressForm | ''>(start.form);
  let with_ = $state(start.with);
  $effect(() => {
    value = form || with_.trim() ? knownAs(form, with_) : '';
  });
</script>

<fieldset class="known">
  <legend>Known as (optional)</legend>
  <div class="row">
    <label>
      <span class="visually-hidden">Form of address</span>
      <select bind:value={form} aria-label="Form of address">
        <option value="">— title —</option>
        {#each ADDRESS_FORMS as f (f)}<option value={f}>{ADDRESS_LABEL[f]}</option>{/each}
      </select>
    </label>
    <label class="grow">
      <span class="visually-hidden">{takesChild(form) ? 'Child’s name' : 'Name used'}</span>
      <input
        bind:value={with_}
        maxlength="60"
        autocomplete="off"
        autocapitalize="words"
        aria-label={takesChild(form) ? 'Child’s name' : 'Name used'}
        placeholder={takesChild(form) ? 'Child’s name, e.g. Ruth' : 'e.g. Kalenga'}
      />
    </label>
  </div>
  {#if value}<p class="hint" data-testid="known-as">
      Known as <b>{value}</b>. Their own name stays as entered above.
    </p>{/if}
</fieldset>

<style>
  .known {
    /* A fieldset will not shrink below its contents unless told to. */
    min-width: 0;
    margin: 0;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.4rem 0.75rem 0.6rem;
  }
  .known legend {
    font-weight: 600;
    padding: 0 0.25rem;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 11rem) minmax(0, 1fr);
    gap: 0.5rem;
  }
  .row select,
  .row input {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }
  @media (max-width: 380px) {
    .row {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .hint {
    margin: 0.4rem 0 0;
    font-size: var(--text-sm);
    color: var(--c-muted);
  }
</style>
