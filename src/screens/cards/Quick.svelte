<script lang="ts">
  /**
   * Quick answers: a box or button for each thing a card is still missing, without opening
   * its page. With `job`, only that job's (the To sort out page).
   */
  import { onDestroy } from 'svelte';
  import NamePick from './NamePick.svelte';
  import Owned from './Owned.svelte';
  import { can } from './can';
  import {
    CARD_TYPES,
    attendOn,
    fieldShown,
    hasPeople,
    jobOf,
    named,
    num,
    qtyFromTitle,
    type Card,
    type Field,
    type Job,
    type Tree,
  } from '../../../shared/cards';
  import type { PlanDoc } from '../../../shared/planner';
  import type { Access, CardsData } from '../../lib/data/cards.svelte';

  let {
    data,
    plan,
    tree,
    access,
    card: c,
    job,
    skipMe = false,
  }: {
    data: CardsData;
    plan: PlanDoc;
    tree: Tree;
    access: Access;
    card: Card;
    job?: Job;
    /** Leaves out whether one is coming oneself (My jobs asks it in large). */
    skipMe?: boolean;
  } = $props();

  const may = $derived(can(data, plan, tree, access, c));
  const uid = $derived(`q-${plan.id}-${c.id}`);
  const missing = $derived(tree.blockers(c));
  const wants = (j: Job) => (!job || job === j) && missing.some((b) => jobOf(b) === j);

  function upd(mut: (x: Card) => void) {
    const after: Card = { ...c, d: { ...c.d }, people: c.people.map((p) => ({ ...p })) };
    mut(after);
    void data.save(plan, c, after);
  }
  function set(f: Field, v: string) {
    const n = Number(v);
    const isNum = f.t === 'money' || f.t === 'pct';
    if (!v || (isNum && !(Number.isFinite(n) && n > 0))) return;
    upd((x) => {
      if (f.k === 'due') x.due = v;
      else if (f.k === 'start' && x.type === 'program') x.time = v;
      else x.d[f.k] = isNum ? n : v;
    });
  }

  // The fields still empty (or not as they must be), that this person may fill in.
  const fields = $derived(
    CARD_TYPES[c.type].fields.filter((f) => {
      if (!f.req || f.k === 'confirmed' || !fieldShown(c, f)) return false;
      if (job && jobOf(f.req) !== job) return false;
      if (!may.edit || (/\(K\)/.test(f.l) && !(may.money && may.full))) return false;
      const v = tree.valueOf(c, f.k);
      return v === undefined || v === null || v === '' || (!!f.ok && v !== f.ok);
    }),
  );
  let waiting: { f: Field; v: string } | null = null;
  let timer: ReturnType<typeof setTimeout>;
  function later(f: Field, v: string) {
    clearTimeout(timer);
    waiting = { f, v };
    if (f.t === 'date' || f.t === 'time') timer = setTimeout(keep, 1200);
    else keep();
  }
  function keep() {
    clearTimeout(timer);
    const w = waiting;
    waiting = null;
    if (w && !(w.f.t === 'date' && w.v < '2000')) set(w.f, w.v);
  }
  onDestroy(keep);
  const qty = $derived(qtyFromTitle(c.title));

  // Who is asked whether they are coming.
  const asked = $derived.by(() => {
    if (c.done || (job && job !== 'confirm' && job !== 'declined')) return [];
    const list = !hasPeople(c.type)
      ? [{ ix: -1, name: c.title, personId: (c.d.personId as string) ?? null, said: String(c.d.confirmed ?? '') }]
      : attendOn(c)
        ? named(c).map((p) => ({ ix: c.people.indexOf(p), name: p.name, personId: p.personId, said: p.confirmed }))
        : [];
    return list.filter(
      (p) =>
        p.said !== 'Yes' &&
        (!job || (job === 'declined') === (p.said === 'No')) &&
        (may.edit || p.personId === data.me) &&
        !(skipMe && p.personId === data.me),
    );
  });
  const answer = (ix: number, v: string) =>
    upd((x) => {
      if (ix < 0) x.d.confirmed = v;
      else x.people[ix]!.confirmed = v;
    });
  /** Someone else in the place of a person who said no. */
  const instead = (ix: number, name: string, personId: string | null) =>
    name.trim() &&
    upd((x) => {
      if (ix < 0) {
        x.title = name;
        delete x.d.confirmed;
        if (personId) x.d.personId = personId;
        else delete x.d.personId;
      } else x.people[ix] = { ...x.people[ix]!, personId, name, confirmed: '' };
    });
  // Once a name is given the box stays, for the next: an item may have several people.
  let another = $state(false);
  // Those who serve in the card's department (Roles), not yet on it: offered first.
  const fromDept = $derived.by(() => {
    const d = data.deptFor(tree, c);
    const ids = d?.ids.filter((x) => !c.people.some((p) => p.personId === x)) ?? [];
    return d && ids.length ? { name: d.name, ids } : null;
  });
  const whoBox = $derived(may.edit && hasPeople(c.type) && (wants('who') || (another && (!job || job === 'who'))));
  const addFirst = (name: string, personId: string | null) =>
    name.trim() &&
    !c.people.some((p) =>
      personId ? p.personId === personId : p.name.trim().toLowerCase() === name.trim().toLowerCase(),
    ) &&
    ((another = true),
    upd((x) =>
      x.people.push({
        id: crypto.randomUUID().slice(0, 8),
        personId,
        name,
        confirmed: '',
        needsT: false,
        tAmt: null,
      }),
    ));
  const fares = $derived(
    may.full && may.money && attendOn(c) && (!job || job === 'price')
      ? named(c).filter((p) => p.needsT && !num(p.tAmt))
      : [],
  );
</script>

{#if whoBox || asked.length || fields.length || fares.length || (c.d.stuck && !skipMe && (!job || job === 'stuck'))}
  <div class="quick" data-testid="quick">
    {#if !job}<Owned {data} card={c} />{/if}
    {#if c.d.stuck && !skipMe && (!job || job === 'stuck')}
      <div class="stuckbox" data-testid="stuck">
        <b>Stuck{c.d.stuckNote ? `: ${c.d.stuckNote}` : ''}</b>
        {#if may.edit}
          <button
            type="button"
            class="btn sm"
            onclick={() =>
              upd((x) => {
                delete x.d.stuck;
                delete x.d.stuckNote;
              })}
          >
            Sorted: not stuck any more
          </button>
        {/if}
      </div>
    {/if}
    {#if whoBox}
      <div class="fld">
        {#if named(c).length}
          <!-- Who is on it so far (the first leads), each to take off again. -->
          <div class="whos" data-testid="quick-people">
            {#each named(c) as p, i (p.id)}
              <span class="who">
                {p.name}{i === 0 && named(c).length > 1 ? (c.type === 'program' ? ' (leading)' : ' (responsible)') : ''}
                <button
                  type="button"
                  aria-label="Take {p.name} off {c.title}"
                  onclick={() => upd((x) => (x.people = x.people.filter((q) => q.id !== p.id)))}
                >
                  ×
                </button>
              </span>
            {/each}
          </div>
        {/if}
        <label for="{uid}-who">
          {named(c).length
            ? 'Add another person (optional)'
            : c.type === 'program'
              ? 'Who is leading? (more than one can be added)'
              : 'Who is responsible? (more than one can be added)'}
        </label>
        <NamePick id="{uid}-who" roll={data.roll} clearOnPick first={fromDept} onpick={addFirst} />
      </div>
    {/if}
    {#each asked as p (p.ix)}
      <div class="ask" role="group" aria-label="Is {p.name} coming?">
        <span>{p.said === 'No' ? `${p.name} said no` : `Is ${p.name} coming?`}</span>
        <span class="seg">
          {#each [['Yes', 'Yes'], ['No', 'No'], ['Awaiting reply', 'Asked, waiting']] as [v, l] (v)}
            <button type="button" class="btn sm" aria-pressed={p.said === v} onclick={() => answer(p.ix, v!)}>
              {l}
            </button>
          {/each}
        </span>
        {#if p.said === 'No' && may.edit}
          <div class="fld">
            <label for="{uid}-in{p.ix}">Someone else instead</label>
            <NamePick id="{uid}-in{p.ix}" roll={data.roll} clearOnPick onpick={(n, pid) => instead(p.ix, n, pid)} />
          </div>
        {/if}
      </div>
    {/each}
    {#if fields.length || fares.length}
      <div class="grid two">
        {#each fields as f (f.k)}
          {@const fid = `${uid}-${f.k}`}
          <div class="fld">
            <label for={fid}>{f.l}</label>
            {#if f.t === 'select'}
              <select
                id={fid}
                value={String(tree.valueOf(c, f.k) ?? '')}
                onchange={(e) => set(f, e.currentTarget.value)}
              >
                {#each f.o ?? [] as o (o)}<option value={o}>{o || 'Choose'}</option>{/each}
              </select>
            {:else if f.t === 'money'}
              <input
                id={fid}
                type="number"
                min="0"
                step="any"
                inputmode="decimal"
                placeholder="0"
                onchange={(e) => set(f, e.currentTarget.value)}
              />
              {#if f.k === 'qty' && qty}
                <button type="button" class="btn sm use" onclick={() => set(f, String(qty))}>
                  Use {qty}
                </button>
              {/if}
            {:else}
              <!-- Typed on a keyboard, a time or date is whole before it is finished (21:01 on the
                   way to 21:15): it is kept after a pause, or on leaving the box. -->
              <input
                id={fid}
                type={f.t}
                placeholder={f.ph}
                maxlength="200"
                onchange={(e) => later(f, e.currentTarget.value.trim())}
                onblur={() => keep()}
              />
            {/if}
          </div>
        {/each}
        {#each fares as p (p.id)}
          <div class="fld">
            <label for="{uid}-t{p.id}">Transport for {p.name} (K)</label>
            <input
              id="{uid}-t{p.id}"
              type="number"
              min="0"
              step="any"
              inputmode="decimal"
              placeholder="0"
              onchange={(e) => {
                const n = Number(e.currentTarget.value);
                if (n > 0) upd((x) => (x.people.find((q) => q.id === p.id)!.tAmt = n));
              }}
            />
          </div>
        {/each}
      </div>
    {/if}
  </div>
{/if}
