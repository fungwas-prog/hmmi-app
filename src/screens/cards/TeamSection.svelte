<script lang="ts">
  /**
   * A card's team: who leads the item (the card and those under it) and, for each member,
   * what they see and change there. Cards under it follow it unless given their own team.
   */
  import NamePick from './NamePick.svelte';
  import {
    accessText,
    effectiveTeam,
    named,
    teamLeadId,
    type Card,
    type CardTeam,
    type CardTeamMember,
    type Tree,
  } from '../../../shared/cards';
  import type { PlanDoc } from '../../../shared/planner';
  import type { Access, CardsData } from '../../lib/data/cards.svelte';
  import type { Nav } from './nav';

  let {
    data,
    plan,
    tree,
    access,
    card,
    nav,
  }: { data: CardsData; plan: PlanDoc; tree: Tree; access: Access; card: Card; nav: Nav } = $props();

  // Those who keep the plan's team set up card teams (they also put the people on the plan).
  const manage = $derived(access.team && access.edit);
  const e = $derived(effectiveTeam(tree, card.id));
  const own = $derived(card.team);
  const leadId = $derived(e ? teamLeadId(e) : null);
  const leadName = $derived(leadId ? data.nameOf(leadId) : '');
  const responsible = $derived(named(card)[0]?.name ?? '');
  let sure = $state(false);
  let error = $state('');

  function save(mut: (t: CardTeam) => void) {
    const t: CardTeam = { leadId: own?.leadId ?? null, members: (own?.members ?? []).map((m) => ({ ...m })) };
    mut(t);
    void data.saveTeam(plan, card.id, t);
  }
  function setMember(ix: number, change: Partial<CardTeamMember>) {
    save((t) => (t.members[ix] = { ...t.members[ix]!, ...change }));
  }
  function addMember(name: string, personId: string | null) {
    error = '';
    if (!name) return;
    if (!personId) return void (error = `${name} is not on the church roll. Add them in People first.`);
    if (personId === leadId || own?.members.some((m) => m.personId === personId)) return;
    save((t) => t.members.push({ personId, name, see: 'own', edit: 'own', money: false }));
  }
  function setLead(name: string, personId: string | null) {
    error = '';
    if (name && !personId) return void (error = `${name} is not on the church roll. Add them in People first.`);
    save((t) => {
      t.leadId = personId;
      t.members = t.members.filter((m) => m.personId !== personId);
    });
  }
  const mineHere = $derived(own?.members.find((m) => m.personId === data.me));
</script>

<h3>Team and access</h3>
<div data-testid="card-team">
  {#if !own}
    {#if e}
      <p class="muted">
        This card follows the team set on “{e.at.title}”. Team lead: {leadName || 'not set'}.
      </p>
      <button type="button" class="btn sm" onclick={() => nav.details(plan.id, e.at.id)}>Open that card ›</button>
    {:else}
      <p class="muted">
        No team is set here. The event’s own team (on its Details page) and the Elders see and change everything. Anyone
        else named on a card sees and changes only their own cards, without money. Set up a team to give someone more or
        less than that in this item.
      </p>
    {/if}
    {#if manage}
      <button type="button" class="btn sm" onclick={() => save(() => {})}>
        {e ? 'Give this card its own team' : 'Set up a team'}
      </button>
    {/if}
  {:else}
    {#if manage}
      <div class="fld">
        <label for="tm-lead">Team lead</label>
        <NamePick
          id="tm-lead"
          roll={data.roll}
          value={own.leadId ? data.nameOf(own.leadId) : ''}
          placeholder={responsible ? `The person responsible (${responsible})` : 'The person responsible (nobody yet)'}
          onpick={setLead}
        />
      </div>
    {:else}
      <p class="muted">Team lead: {leadName || 'not set'}.</p>
    {/if}
    <p class="muted" style="margin-top:0.4rem">
      The lead sees and changes everything in this item. Anyone else named on a card here sees and changes only their
      own cards, unless they are listed below. {own.members.length ? 'Members:' : 'No members listed yet.'}
    </p>
    {#each own.members as m, ix (m.personId)}
      <div class="pbox" data-testid="team-member">
        <div class="phead">
          <span class="ttl">{m.name}</span><span class="pill">Member</span>
        </div>
        <div class="grid" style="margin-top:0.5rem">
          <div class="fld">
            <label for="tm-{ix}-see">Can see</label>
            <select
              id="tm-{ix}-see"
              value={m.see}
              disabled={!manage}
              onchange={(ev) => setMember(ix, { see: ev.currentTarget.value as CardTeamMember['see'] })}
            >
              <option value="own">Only cards they are on</option>
              <option value="all">Everything in this item</option>
            </select>
          </div>
          <div class="fld">
            <label for="tm-{ix}-edit">Can edit</label>
            <select
              id="tm-{ix}-edit"
              value={m.edit}
              disabled={!manage}
              onchange={(ev) => setMember(ix, { edit: ev.currentTarget.value as CardTeamMember['edit'] })}
            >
              <option value="none">Nothing</option>
              <option value="own">Only cards they are on</option>
              <option value="all">Everything in this item</option>
            </select>
          </div>
          <div class="fld">
            <label class="chk">
              <input
                type="checkbox"
                checked={m.money}
                disabled={!manage}
                onchange={(ev) => setMember(ix, { money: ev.currentTarget.checked })}
              />Can see money
            </label>
          </div>
        </div>
        {#if manage}
          <div class="foot">
            <button type="button" class="btn sm" onclick={() => (data.as = { id: m.personId, name: m.name })}>
              View as {m.name} ›
            </button>
            <button
              type="button"
              class="btn sm danger"
              aria-label="Remove {m.name} from the team"
              onclick={() => save((t) => t.members.splice(ix, 1))}
            >
              Remove from team
            </button>
          </div>
        {/if}
      </div>
    {/each}
    {#if manage}
      <div class="fld" style="margin-top:0.6rem">
        <label for="tm-add">Add a team member</label>
        <NamePick id="tm-add" roll={data.roll} clearOnPick onpick={addMember} />
      </div>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      <div class="foot">
        {#if !sure}
          <button type="button" class="btn sm danger" onclick={() => (sure = true)}>Remove this team</button>
        {:else}
          <span>Remove the team from this item? Its members go back to their own cards only.</span>
          <button
            type="button"
            class="btn sm danger"
            onclick={() => {
              sure = false;
              void data.saveTeam(plan, card.id, null);
            }}
          >
            Remove
          </button>
          <button type="button" class="btn sm" onclick={() => (sure = false)}>Keep</button>
        {/if}
      </div>
    {:else if mineHere}
      <div class="hint">Your access here: {accessText(mineHere)}.</div>
    {/if}
  {/if}
  <p class="muted" style="margin-top:0.5rem">
    What each person may change is checked by the app’s database. What they see (cards and money) is applied by this
    page: a guide for the team, not a lock.
  </p>
</div>
