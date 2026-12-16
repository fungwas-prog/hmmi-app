<script lang="ts">
  import { resizePortrait, type PersonDetails } from '../../screens/checkin/actions';

  /** The personal details groups, shared by "Add a member or visitor" and the person page. */
  let { details = $bindable() }: { details: PersonDetails } = $props();
  let photoError = $state('');
  const today = new Date().toISOString().slice(0, 10);

  async function pickPhoto(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    photoError = '';
    if (!file) return;
    try {
      details.portrait = await resizePortrait(file);
    } catch (err) {
      photoError = (err as Error).message || 'This photo could not be used. Try another one.';
    }
  }
</script>

<fieldset>
  <legend>Contact</legend>
  <div class="grid">
    <label>
      Email
      <input bind:value={details.email} type="email" inputmode="email" autocomplete="off" autocapitalize="none" />
    </label>
    <label>Address or area <input bind:value={details.address} autocomplete="off" /></label>
  </div>
</fieldset>

<fieldset>
  <legend>About them</legend>
  <div class="grid">
    <label>Middle name <input bind:value={details.middleName} autocomplete="off" autocapitalize="words" /></label>
    <label>Date of birth <input bind:value={details.birthDate} type="date" max={today} /></label>
    <label>Occupation or school <input bind:value={details.occupation} autocomplete="off" maxlength="120" /></label>
    <label>Employer (optional) <input bind:value={details.employer} autocomplete="off" maxlength="120" /></label>
    <label class="wide-field">
      Qualifications (optional)
      <input
        bind:value={details.qualifications}
        autocomplete="off"
        maxlength="300"
        placeholder="e.g. Diploma in Nursing, Grade 12, Electrician (trade test)"
      />
    </label>
  </div>
</fieldset>

<fieldset>
  <legend>Where they are coming from</legend>
  <div class="grid">
    <label>Town or area <input bind:value={details.comingFrom} autocomplete="off" /></label>
    <label>Home church <input bind:value={details.homeChurch} autocomplete="off" /></label>
  </div>
  <p class="q" id="staying-q">Are they staying?</p>
  <div class="chips" role="radiogroup" aria-labelledby="staying-q">
    <label class:on={details.staying === 'visiting'}>
      <input type="radio" bind:group={details.staying} value="visiting" /> Just visiting
    </label>
    <label class:on={details.staying === 'staying'}>
      <input type="radio" bind:group={details.staying} value="staying" /> Come to stay
    </label>
    <label class:on={details.staying === 'unsure'}>
      <input type="radio" bind:group={details.staying} value="unsure" /> Not sure yet
    </label>
  </div>
</fieldset>

<fieldset>
  <legend>Baptized?</legend>
  <div class="chips" role="radiogroup" aria-label="Baptized?">
    <label class:on={details.baptized === 'yes'}>
      <input type="radio" bind:group={details.baptized} value="yes" /> Yes
    </label>
    <label class:on={details.baptized === 'no'}>
      <input type="radio" bind:group={details.baptized} value="no" /> No
    </label>
    <label class:on={details.baptized === 'unsure'}>
      <input type="radio" bind:group={details.baptized} value="unsure" /> Not sure
    </label>
  </div>
  {#if details.baptized === 'no' || details.baptized === 'unsure'}
    <label class="check">
      <input type="checkbox" bind:checked={details.wantsBaptism} /> Would like to be baptized
    </label>
  {/if}
</fieldset>

<fieldset>
  <legend>Portrait</legend>
  <div class="photo">
    {#if details.portrait}
      <img src={details.portrait} alt="Portrait preview" />
    {/if}
    <label class="btn">
      {details.portrait ? 'Change photo' : 'Take or choose a photo'}
      <input class="visually-hidden" type="file" accept="image/*" capture="user" onchange={pickPhoto} />
    </label>
    {#if details.portrait}
      <button type="button" class="btn" onclick={() => (details.portrait = '')}>Remove</button>
    {/if}
  </div>
  {#if photoError}<p class="error" role="alert">{photoError}</p>{/if}
</fieldset>

<style>
  .wide-field {
    grid-column: 1 / -1;
  }
</style>
