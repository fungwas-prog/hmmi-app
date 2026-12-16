<script lang="ts">
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { PeopleData, RollEntry } from '../../lib/data/people.svelte';
  import { REASON_LABEL, type DupPair } from '../../../shared/duplicates';
  import Modal from '../../lib/Modal.svelte';
  import { dismissPair, mergePeople } from './merge';

  let {
    data,
    sync,
    pairs,
    copyAttendance = true,
    onclose,
  }: {
    data: PeopleData;
    sync: SyncEngine;
    pairs: DupPair[];
    copyAttendance?: boolean;
    onclose: (msg?: string) => void;
  } = $props();

  const byId = $derived(new Map(data.people.map((p) => [p.id, p])));
  let merging = $state<{ pair: DupPair; keep: string } | null>(null);
  let busy = $state(false);
  let note = $state('');

  function describe(p: RollEntry) {
    const fam = p.familyId ? data.families.get(p.familyId)?.name : null;
    return [p.kind === 'visitor' ? 'Visitor' : 'Member', p.phone, fam].filter(Boolean).join(' · ');
  }

  function startMerge(pair: DupPair) {
    // Suggest keeping the member over the visitor; otherwise the first.
    const keep = pair.a.kind === 'member' || pair.b.kind !== 'member' ? pair.a.id : pair.b.id;
    merging = { pair, keep };
  }

  async function confirmMerge() {
    if (!merging) return;
    const keep = byId.get(merging.keep);
    const other = merging.keep === merging.pair.a.id ? merging.pair.b.id : merging.pair.a.id;
    const dup = byId.get(other);
    if (!keep || !dup) return;
    busy = true;
    const r = await mergePeople(sync, data.db, data, keep, dup, copyAttendance);
    busy = false;
    merging = null;
    note = copyAttendance
      ? `${dup.name} merged into ${keep.name}: ${r.attendance} attendance record${r.attendance === 1 ? '' : 's'} copied, ${r.details} detail${r.details === 1 ? '' : 's'} filled in.`
      : `${dup.name} merged into ${keep.name}: ${r.details} detail${r.details === 1 ? '' : 's'} filled in. Their attendance now counts for ${keep.name}.`;
  }

  async function different(pair: DupPair) {
    await dismissPair(sync, pair.a.id, pair.b.id);
    note = `${pair.a.name} and ${pair.b.name} kept as different people.`;
  }
</script>

<Modal title="Possible duplicates ({pairs.length})" onclose={() => onclose()}>
  <div class="form">
    <p class="hint">
      These look like the same person entered twice. Merging keeps one record, {copyAttendance
        ? 'copies attendance and missing details from the other'
        : 'fills in missing details from the other (its attendance then counts for the one kept)'}, and hides it.
      Nothing is deleted.
    </p>
    {#if note}<p class="note" role="status">{note}</p>{/if}

    {#if merging}
      {@const a = byId.get(merging.pair.a.id)}
      {@const b = byId.get(merging.pair.b.id)}
      {#if a && b}
        <fieldset>
          <legend>Which record do you keep?</legend>
          {#each [a, b] as p (p.id)}
            <label class="check">
              <input type="radio" bind:group={merging.keep} value={p.id} />
              <span><strong>{p.name}</strong> <span class="hint">{describe(p)}</span></span>
            </label>
          {/each}
        </fieldset>
        <div class="actions">
          <button class="btn" onclick={() => (merging = null)}>Back</button>
          <button class="btn btn-primary" onclick={confirmMerge} disabled={busy}>
            Merge into {byId.get(merging.keep)?.name}
          </button>
        </div>
      {/if}
    {:else if pairs.length === 0}
      <p>No possible duplicates left to review.</p>
      <div class="actions">
        <button class="btn btn-primary" onclick={() => onclose(note || undefined)}>Done</button>
      </div>
    {:else}
      <ul class="pairs">
        {#each pairs as pair (pair.key)}
          {@const a = byId.get(pair.a.id)}
          {@const b = byId.get(pair.b.id)}
          {#if a && b}
            <li data-testid="dup-pair">
              <span class="reason">{REASON_LABEL[pair.reason]}</span>
              <div class="two">
                <div><strong>{a.name}</strong><span class="hint">{describe(a)}</span></div>
                <div><strong>{b.name}</strong><span class="hint">{describe(b)}</span></div>
              </div>
              <div class="row">
                <button class="btn" onclick={() => different(pair)}>Not the same person</button>
                <button class="btn btn-primary" onclick={() => startMerge(pair)}>Merge…</button>
              </div>
            </li>
          {/if}
        {/each}
      </ul>
    {/if}
  </div>
</Modal>

<style>
  .pairs {
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }
  .pairs li {
    padding: 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
    display: grid;
    gap: 0.5rem;
  }
  .reason {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--c-wait);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
  }
  .two div {
    display: flex;
    flex-direction: column;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .note {
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius);
    background: var(--c-ok-bg);
  }
</style>
