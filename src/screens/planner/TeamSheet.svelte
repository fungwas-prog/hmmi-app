<script lang="ts">
  /**
   * A plan's team: each person with a role (Project lead, Moderator, Electrician…)
   * and what they may change; and who sees the plan and each of its parts. The
   * Project lead (and Elders) keep it.
   */
  import { onDestroy } from 'svelte';
  import { collection, onSnapshot, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import PeoplePicker from '../../lib/PeoplePicker.svelte';
  import {
    RIGHTS,
    ROLE_PRESETS,
    type Part,
    type PlanDoc,
    type Right,
    type TeamMember,
    type Visibility,
  } from '../../../shared/planner';

  let { plan, uid, canTeam, onclose }: { plan: PlanDoc; uid: string; canTeam: boolean; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let members = $state<Record<string, TeamMember>>(structuredClone($state.snapshot(plan.members)));
  // svelte-ignore state_referenced_locally
  let open = $state(plan.open);
  // svelte-ignore state_referenced_locally
  let show = $state<Record<Part, Visibility>>({ ...plan.show });
  let addIds = $state<string[]>([]);
  let addOthers = $state<string[]>([]);
  let preset = $state(ROLE_PRESETS[1]!.role);
  let custom = $state('');
  let names = $state<Map<string, string>>(new Map());
  let saved = $state('');
  let stop: Unsubscribe | null = null;
  void getDb().then((db) => {
    stop = onSnapshot(
      collection(db, 'people'),
      (snap) => (names = new Map(snap.docs.map((d) => [d.id, String(d.get('name') ?? '')]))),
      () => {},
    );
  });
  onDestroy(() => stop?.());

  // What the whole church sees of an open plan (its programme is among its cards).
  const PART_LABEL: Partial<Record<Part, string>> = { tasks: 'The cards', budget: 'The money' };
  // 'budget' and 'lines' are rights from the earlier Planner, kept on plans that have them.
  const OLD: Partial<Record<Right, string>> = {
    budget: 'Budget (earlier Planner)',
    lines: 'Own budget lines (earlier Planner)',
  };
  const label = (r: Right) =>
    r === 'lead' ? 'Everything' : r in RIGHTS ? RIGHTS[r as keyof typeof RIGHTS].split(' (')[0] : (OLD[r] ?? r);

  function add() {
    const p = ROLE_PRESETS.find((x) => x.role === preset);
    const role = preset === 'other' ? custom.trim().slice(0, 60) || 'Team member' : preset;
    for (const id of addIds)
      members[id] = { name: (names.get(id) ?? '').slice(0, 120), role, rights: [...(p?.rights ?? [])] };
    addIds = [];
    addOthers = [];
    custom = '';
  }
  function toggle(id: string, r: Right) {
    const m = members[id]!;
    m.rights = m.rights.includes(r) ? m.rights.filter((x) => x !== r) : [...m.rights.filter((x) => x !== 'lead'), r];
  }
  async function save() {
    const sync = await syncFor(uid);
    const clean = $state.snapshot(members) as Record<string, TeamMember>;
    await sync.submit({
      path: `plans/${plan.id}`,
      data: { members: clean, memberIds: Object.keys(clean), open, show: $state.snapshot(show) },
      merge: true,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Team: ${plan.title}`,
    });
    saved = 'Saved.';
  }
</script>

<Modal title="Team · {plan.title}" {onclose}>
  <div class="form">
    {#if !Object.keys(members).length}<p class="muted">Nobody on the team yet.</p>{/if}
    <ul class="team">
      {#each Object.entries(members) as [id, m] (id)}
        <li data-testid="team-member">
          <div class="who">
            <b>{m.name || names.get(id) || '…'}</b>
            {#if canTeam}
              <input aria-label="Role of {m.name}" bind:value={members[id]!.role} maxlength="60" autocomplete="off" />
            {:else}<span class="muted">{m.role}</span>{/if}
          </div>
          <div class="rights" role="group" aria-label="What {m.name} may change">
            {#if canTeam}
              <label class="chip">
                <input type="checkbox" checked={m.rights.includes('lead')} onchange={() => toggle(id, 'lead')} /> Everything
              </label>
              {#each Object.keys(RIGHTS) as r (r)}
                <label class="chip">
                  <input
                    type="checkbox"
                    checked={m.rights.includes('lead') || m.rights.includes(r as Right)}
                    disabled={m.rights.includes('lead')}
                    onchange={() => toggle(id, r as Right)}
                  />
                  {label(r as Right)}
                </label>
              {/each}
              <button
                class="x"
                type="button"
                onclick={() => delete members[id]}
                aria-label="Remove {m.name} from the team"
              >
                ✕
              </button>
            {:else}
              <span class="muted">
                {m.rights.length ? m.rights.map(label).join(', ') : 'Ticks off their own tasks'}
              </span>
            {/if}
          </div>
        </li>
      {/each}
    </ul>

    {#if canTeam}
      <fieldset>
        <legend>Add to the team</legend>
        <PeoplePicker label="People" bind:ids={addIds} bind:others={addOthers} />
        {#if addOthers.length}<p class="muted">Only people in the app can be on the team.</p>{/if}
        <label class="stack">
          Role
          <select bind:value={preset} aria-label="Role">
            {#each ROLE_PRESETS as p (p.role)}<option value={p.role}>{p.role} — {p.note}</option>{/each}
            <option value="other">Another role…</option>
          </select>
        </label>
        {#if preset === 'other'}
          <label class="stack">
            Role name <input bind:value={custom} maxlength="60" placeholder="e.g. Head of security" />
          </label>
        {/if}
        <button type="button" class="btn" onclick={add} disabled={!addIds.length}>+ Add {addIds.length || ''}</button>
      </fieldset>

      <fieldset>
        <legend>Who sees this plan</legend>
        <label class="check">
          <input type="radio" bind:group={open} value={false} /> The team only (and the Elders)
        </label>
        <label class="check"><input type="radio" bind:group={open} value={true} /> The whole church</label>
        {#if open}
          {#each Object.keys(PART_LABEL) as part (part)}
            <label class="row">
              {PART_LABEL[part as Part]}
              <select bind:value={show[part as Part]} aria-label="Who sees the {PART_LABEL[part as Part]}">
                <option value="everyone">Everyone</option>
                <option value="team">The team only</option>
              </select>
            </label>
          {/each}
        {/if}
      </fieldset>
      {#if saved}<p role="status">{saved}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={onclose}>Close</button>
        <button type="button" class="btn btn-primary" onclick={save}>Save team</button>
      </div>
    {:else}
      <p class="muted">
        {plan.open ? 'Open to the whole church' : 'For the team and the Elders'}. The Project lead keeps the team.
      </p>
    {/if}
  </div>
</Modal>

<style>
  fieldset {
    min-width: 0;
  }
  fieldset select {
    width: 100%;
    max-width: 100%;
  }
  .team {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .team li {
    display: grid;
    gap: 0.3rem;
    padding: 0.5rem 0;
    border-top: 1px solid var(--c-border);
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .who input {
    min-height: 38px;
    padding: 0 0.5rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
  }
  .rights {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    align-items: center;
  }
  .chip {
    display: inline-flex;
    gap: 0.3rem;
    align-items: center;
    padding: 0.2rem 0.6rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    font-size: var(--text-sm);
  }
  .x {
    border: 0;
    background: none;
    color: var(--c-bad);
    min-width: 36px;
    min-height: 36px;
  }
  .check,
  .row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: var(--tap);
  }
  .row {
    justify-content: space-between;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
</style>
