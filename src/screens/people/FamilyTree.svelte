<script lang="ts">
  /**
   * A person's family tree: grandparents, parents, spouses, brothers and sisters,
   * sons and daughters (each with their husband or wife) and grandchildren, across
   * households; someone in another household shows its name. Tap a name to move the tree
   * to them. Ushers add a father, mother, spouse or child: someone on the roll, or a new
   * person (a relative who is not a member is kept off Check-In as "Family only").
   * Linking a husband or wife then asks where the couple lives (for Check-In and giving).
   */
  import type { SyncEngine } from '../../lib/sync/engine';
  import type { PeopleData, RollEntry } from '../../lib/data/people.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { coupleFamilyName, relatives, spousesOf, wouldLoop, type TreePerson } from '../../../shared/tree';
  import type { FamilyRole } from '../../../shared/people';
  import { createFamily, setFamily, setLinks } from './actions';

  let {
    data,
    sync,
    personId,
    canEdit,
    onopen,
    onclose,
  }: {
    data: PeopleData;
    sync: SyncEngine;
    personId: string;
    canEdit: boolean;
    onopen?: (p: RollEntry) => void;
    onclose: () => void;
  } = $props();

  type Kind = 'father' | 'mother' | 'spouse' | 'child';
  // svelte-ignore state_referenced_locally
  let focus = $state(personId);
  let adding = $state<Kind | null>(null);
  let q = $state('');
  let newName = $state('');
  let newGender = $state<'Male' | 'Female' | ''>('');
  let member = $state(false);
  // For a child of someone whose gender is not set: are they the father or the mother?
  let parentAs = $state<'fatherId' | 'motherId' | ''>('');
  let error = $state('');

  const all = $derived(new Map<string, TreePerson & RollEntry>(data.people.map((p) => [p.id, p])));
  const me = $derived(all.get(focus));
  const rel = $derived(relatives(all, focus));
  const LABEL: Record<Kind, string> = {
    father: 'Father',
    mother: 'Mother',
    spouse: 'Husband or wife',
    child: 'Son or daughter',
  };
  const familyName = (id: string | null) => (id ? (data.families.get(id)?.name ?? null) : null);
  /** The other household someone lives in, shown on their name. */
  const elsewhere = (p: RollEntry) => (p.familyId && p.familyId !== me?.familyId ? familyName(p.familyId) : null);

  const candidates = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return data.people.filter((p) => p.id !== focus && p.name.toLowerCase().includes(needle)).slice(0, 8);
  });

  function start(k: Kind) {
    adding = k;
    q = '';
    newName = '';
    newGender = k === 'father' ? 'Male' : k === 'mother' ? 'Female' : '';
    member = false;
    parentAs = '';
    error = '';
  }

  async function link(other: RollEntry) {
    if (!me || !adding) return;
    error = '';
    if (adding === 'father' || adding === 'mother') {
      if (wouldLoop(all, focus, other.id))
        return void (error = `${other.name} cannot be a parent of their own ancestor.`);
      await setLinks(sync, me, { [`${adding}Id`]: other.id });
    } else if (adding === 'child') {
      if (wouldLoop(all, other.id, focus)) return void (error = `${me.name} is already ${other.name}'s descendant.`);
      const as = me.gender === 'Female' ? 'motherId' : me.gender === 'Male' ? 'fatherId' : parentAs;
      if (!as) return void (error = `Is ${me.name} the father or the mother?`);
      await setLinks(sync, other, { [as]: focus });
    } else {
      // Married: recorded on both people.
      if (!me.spouseIds.includes(other.id)) await setLinks(sync, me, { spouseIds: [...me.spouseIds, other.id] });
      if (!other.spouseIds.includes(focus)) await setLinks(sync, other, { spouseIds: [...other.spouseIds, focus] });
      if (!me.familyId || me.familyId !== other.familyId) askHome(me, other);
    }
    adding = null;
  }

  // Where a newly married couple lives: their own new family, with one of their families,
  // or as they are. Their links to their parents stay on the tree whatever is chosen.
  let wed = $state<{
    a: RollEntry;
    b: RollEntry;
    choice: string; // 'new' | 'keep' | 'join:a' | 'join:b'
    name: string;
    head: string;
  } | null>(null);
  let moving = $state(false);
  const others = (p: RollEntry) => data.people.filter((x) => x.familyId === p.familyId && x.id !== p.id).length;
  function askHome(a: RollEntry, b: RollEntry) {
    const husband = a.gender === 'Male' ? a : b.gender === 'Male' ? b : a;
    // A head of a family keeps it: the other usually joins them.
    const choice = a.familyRole === 'head' ? 'join:a' : b.familyRole === 'head' ? 'join:b' : 'new';
    // A name already in use (his parents' "Banda family") gets his first name: "John Banda family".
    const taken = new Set([...data.families.values()].map((f) => f.name.toLowerCase()));
    let name = coupleFamilyName(a, b);
    if (taken.has(name.toLowerCase())) name = `${husband.name.trim()} family`;
    wed = { a, b, choice, name, head: husband.id };
  }
  /** Leaving a family that has others in it, as its head, leaves it without one. */
  const headLeaving = $derived.by(() => {
    if (!wed) return [] as RollEntry[];
    const { a, b, choice } = wed;
    const leaving = choice === 'new' ? [a, b] : choice === 'join:a' ? [b] : choice === 'join:b' ? [a] : [];
    return leaving.filter((p) => p.familyRole === 'head' && others(p) > 0);
  });
  async function saveHome() {
    if (!wed || moving) return;
    const { a, b, choice, name, head } = wed;
    moving = true;
    try {
      if (choice === 'new') {
        if (!name.trim()) return;
        const id = await createFamily(sync, name);
        await setFamily(sync, a, id, a.id === head ? 'head' : 'spouse');
        await setFamily(sync, b, id, b.id === head ? 'head' : 'spouse');
      } else if (choice.startsWith('join:')) {
        const [host, joiner] = choice === 'join:a' ? [a, b] : [b, a];
        // The head's husband or wife is "Spouse"; a son's or daughter's is an in-law.
        const role: FamilyRole = host.familyRole === 'head' ? 'spouse' : 'in_law';
        await setFamily(sync, joiner, host.familyId, role);
      }
      wed = null;
    } finally {
      moving = false;
    }
  }

  async function createAndLink() {
    error = '';
    if (!newName.trim()) return void (error = 'Enter the name');
    if (adding === 'child' && !me?.gender && !parentAs)
      return void (error = `Is ${me?.name} the father or the mother?`);
    const id = `m-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
    await sync.submit({
      path: `people/${id}`,
      data: {
        name: newName.trim().slice(0, 120),
        kind: 'member',
        status: member ? 'active' : 'relative',
        familyId: null,
        phone: null,
        gender: newGender || null,
      },
      byFields: ['createdBy', 'updatedBy'],
      stamp: ['createdAt', 'updatedAt'],
      label: `Add ${newName.trim()} to the family tree`,
    });
    const created: RollEntry = {
      id,
      name: newName.trim(),
      knownAs: '',
      kind: 'member',
      status: member ? 'active' : 'relative',
      familyId: null,
      familyRole: null,
      phone: null,
      gender: newGender || null,
      fatherId: null,
      motherId: null,
      spouseIds: [],
    };
    await link(created);
  }

  async function unlink(kind: 'fatherId' | 'motherId' | 'spouse' | 'child', other: RollEntry) {
    if (!me) return;
    if (kind === 'spouse') {
      await setLinks(sync, me, { spouseIds: me.spouseIds.filter((x) => x !== other.id) });
      await setLinks(sync, other, { spouseIds: other.spouseIds.filter((x) => x !== focus) });
    } else if (kind === 'child') {
      await setLinks(sync, other, other.fatherId === focus ? { fatherId: null } : { motherId: null });
    } else await setLinks(sync, me, { [kind]: null });
  }
  const note = (p: RollEntry) => (p.status === 'deceased' ? ' †' : p.status === 'relative' ? ' ·' : '');
</script>

{#snippet chip(p: RollEntry, remove?: () => void)}
  {@const home = elsewhere(p)}
  <span class="chip" class:male={p.gender === 'Male'} class:female={p.gender === 'Female'}>
    <button class="name" onclick={() => (focus = p.id)} title="Show {p.name}'s tree">
      {p.name}{note(p)}{#if home}<small class="home">{home}</small>{/if}
    </button>
    {#if canEdit && remove}
      <button class="x" onclick={remove} aria-label="Unlink {p.name}">✕</button>
    {/if}
  </span>
{/snippet}

{#snippet row(label: string, people: RollEntry[], remove?: (p: RollEntry) => () => void, add?: Kind[])}
  {#if people.length || (canEdit && add?.length)}
    <div class="gen" role="group" aria-label={label}>
      <span class="label">{label}</span>
      <div class="chips">
        {#each people as p (p.id)}{@render chip(p, remove?.(p))}{/each}
        {#if canEdit}
          {#each add ?? [] as k (k)}
            <button class="add" onclick={() => start(k)}>+ {LABEL[k]}</button>
          {/each}
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

<Modal title="Family tree" {onclose}>
  {#if me && rel}
    <div class="tree" data-testid="family-tree">
      {@render row('Grandparents', rel.grandparents as RollEntry[])}
      {@render row(
        'Parents',
        rel.parents as RollEntry[],
        (p) => () => unlink(p.id === me.fatherId ? 'fatherId' : 'motherId', p),
        [...(me.fatherId ? [] : (['father'] as Kind[])), ...(me.motherId ? [] : (['mother'] as Kind[]))],
      )}
      <div class="gen centre" role="group" aria-label="{me.name} and spouse">
        <span class="label">
          {me.name}{#if familyName(me.familyId)}
            · {familyName(me.familyId)}{/if}
        </span>
        <div class="chips">
          <span class="chip me">
            {#if onopen}
              <button class="name" onclick={() => onopen(me)}>{me.name}{note(me)}</button>
            {:else}<b class="name">{me.name}</b>{/if}
          </span>
          {#each rel.spouses as s (s.id)}{@render chip(s as RollEntry, () => unlink('spouse', s as RollEntry))}{/each}
          {#if canEdit}<button class="add" onclick={() => start('spouse')}>+ {LABEL.spouse}</button>{/if}
        </div>
      </div>
      {@render row('Brothers and sisters', rel.siblings as RollEntry[])}
      {#if rel.children.length || canEdit}
        <div class="gen" role="group" aria-label="Sons and daughters">
          <span class="label">Sons and daughters</span>
          <div class="chips">
            {#each rel.children as c (c.id)}
              {@const partners = spousesOf(all, c.id) as RollEntry[]}
              <span class="couple" class:alone={!partners.length}>
                {@render chip(c as RollEntry, () => unlink('child', c as RollEntry))}
                {#each partners as s (s.id)}<span class="amp" aria-hidden="true">&amp;</span>{@render chip(s)}{/each}
              </span>
            {/each}
            {#if canEdit}<button class="add" onclick={() => start('child')}>+ {LABEL.child}</button>{/if}
          </div>
        </div>
      {/if}
      {@render row('Grandchildren', rel.grandchildren as RollEntry[])}
      {#if focus !== personId}
        <button class="link" onclick={() => (focus = personId)}>‹ Back to {all.get(personId)?.name}</button>
      {/if}
      <p class="hint">
        Tap a name to see their tree. † passed away · “·” family only (not a member) · a small name under someone is the
        family they live in.
      </p>
    </div>
  {/if}
</Modal>

{#if adding && me}
  <Modal title="{LABEL[adding]} of {me.name}" onclose={() => (adding = null)}>
    <div class="form">
      {#if adding === 'child' && !me.gender}
        <fieldset class="as">
          <legend>{me.name} is their</legend>
          <label class="check"><input type="radio" value="fatherId" bind:group={parentAs} /> Father</label>
          <label class="check"><input type="radio" value="motherId" bind:group={parentAs} /> Mother</label>
        </fieldset>
      {/if}
      <label class="stack">
        Someone already in the app
        <input type="search" bind:value={q} placeholder="Type a name…" autocomplete="off" />
      </label>
      {#if candidates.length}
        <ul class="pick">
          {#each candidates as c (c.id)}
            <li><button class="btn" onclick={() => link(c)}>{c.name}</button></li>
          {/each}
        </ul>
      {/if}
      <fieldset>
        <legend>Or someone new</legend>
        <label class="stack">Full name <input bind:value={newName} maxlength="120" autocomplete="off" /></label>
        <label class="stack">
          Gender
          <select bind:value={newGender}>
            <option value="">—</option>
            <option>Male</option>
            <option>Female</option>
          </select>
        </label>
        <label class="check">
          <input type="checkbox" bind:checked={member} /> A member of the church (on Check-In)
        </label>
        <button class="btn btn-primary" onclick={createAndLink}>Add {newName.trim() || 'them'}</button>
      </fieldset>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </div>
  </Modal>
{/if}

{#if wed}
  {@const { a, b } = wed}
  <Modal title="Where will {a.name} and {b.name} live?" onclose={() => (wed = null)}>
    <div class="form">
      <p class="hint">
        They are now husband and wife on the family tree, and their parents stay linked. Choose their family for
        Check-In and giving.
      </p>
      <fieldset class="homes">
        <legend>Their family</legend>
        <label class="check">
          <input type="radio" value="new" bind:group={wed.choice} /> A new family of their own
        </label>
        {#if wed.choice === 'new'}
          <div class="sub">
            <label class="stack">Name <input bind:value={wed.name} maxlength="80" autocomplete="off" /></label>
            <label class="stack">
              Head of the family
              <select bind:value={wed.head}>
                <option value={a.id}>{a.name}</option>
                <option value={b.id}>{b.name}</option>
              </select>
            </label>
          </div>
        {/if}
        {#each [['join:a', a, b], ['join:b', b, a]] as [key, host, joiner] (key)}
          {@const h = host as RollEntry}
          {#if h.familyId && familyName(h.familyId)}
            <label class="check">
              <input type="radio" value={key} bind:group={wed.choice} />
              {(joiner as RollEntry).name} joins the {familyName(h.familyId)}
              {h.familyRole === 'head' ? '(as spouse)' : '(as an in-law)'}
            </label>
          {/if}
        {/each}
        <label class="check">
          <input type="radio" value="keep" bind:group={wed.choice} /> Leave their families as they are
        </label>
      </fieldset>
      {#each headLeaving as h (h.id)}
        <p class="warn">{h.name} is head of the {familyName(h.familyId)}: choose its new head afterwards.</p>
      {/each}
      <div class="actions">
        <button class="btn" onclick={() => (wed = null)}>Not now</button>
        <button
          class="btn btn-primary"
          disabled={moving || (wed.choice === 'new' && !wed.name.trim())}
          onclick={saveHome}
        >
          Save
        </button>
      </div>
    </div>
  </Modal>
{/if}

<style>
  .couple {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
    padding: 0.15rem 0.3rem;
    border-radius: 1.2rem;
    background: color-mix(in srgb, var(--c-brand) 7%, transparent);
  }
  .couple.alone {
    padding: 0;
    background: none;
  }
  .amp {
    color: var(--c-muted);
    font-weight: 600;
  }
  .home {
    display: block;
    color: var(--c-muted);
    font-size: 0.8125rem;
    font-weight: 400;
  }
  .homes,
  .as {
    display: grid;
    gap: 0.4rem;
  }
  .sub {
    display: grid;
    gap: 0.5rem;
    margin: 0 0 0.4rem 1.75rem;
  }
  .warn {
    margin: 0;
    color: var(--c-wait);
    font-weight: 600;
  }
  .tree {
    display: grid;
    gap: 0.6rem;
  }
  .gen {
    display: grid;
    gap: 0.25rem;
    padding: 0.4rem 0.6rem;
    border-left: 3px solid var(--c-border);
  }
  .gen.centre {
    border-left-color: var(--c-brand);
    background: var(--c-surface);
    border-radius: 0 var(--radius) var(--radius) 0;
  }
  .label {
    font-size: var(--text-sm);
    color: var(--c-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-bg);
  }
  .chip.male {
    border-color: #6b9be0;
  }
  .chip.female {
    border-color: #d98ab5;
  }
  .chip.me {
    border: 2px solid var(--c-brand);
  }
  .name {
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    padding: 0.35rem 0.8rem;
    min-height: 40px;
    cursor: pointer;
  }
  .x {
    border: 0;
    background: none;
    color: var(--c-bad);
    min-width: 36px;
    min-height: 36px;
  }
  .add {
    border: 1px dashed var(--c-border);
    border-radius: 999px;
    background: none;
    color: var(--c-brand);
    padding: 0.35rem 0.8rem;
    min-height: 40px;
  }
  .pick {
    list-style: none;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .check {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    min-height: var(--tap);
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    justify-self: start;
  }
  .hint {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0;
  }
  .error {
    color: var(--c-bad);
  }
</style>
