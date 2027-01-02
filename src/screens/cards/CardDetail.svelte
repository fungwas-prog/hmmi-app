<script lang="ts">
  /** A card's details: only what its type needs, who is on it, payment, a reminder and notes. */
  import { linked } from '../../lib/cardLink';
  import AddCard from './AddCard.svelte';
  import Pills from './Pills.svelte';
  import NamePick from './NamePick.svelte';
  import MoveCard from './MoveCard.svelte';
  import TeamSection from './TeamSection.svelte';
  import Checklist from './Checklist.svelte';
  import Owned from './Owned.svelte';
  import Attachments from '../../lib/Attachments.svelte';
  import {
    CARD_TYPES,
    CONFIRM,
    TYPE_KEYS,
    attendOn,
    cardDates,
    fieldShown,
    firstName,
    hasPeople,
    kwachaShort,
    longDate,
    listOf,
    named,
    placesLeft,
    wantedText,
    normName,
    nudgeText,
    num,
    qtyFromTitle,
    stateOf,
    waNumber,
    type Card,
    type CardDate,
    type CardType,
    type Field,
    type Tree,
  } from '../../../shared/cards';
  import type { PlanDoc } from '../../../shared/planner';
  import { churchDate } from '../../../shared/attendance';
  import { can } from './can';
  import type { Access, CardsData } from '../../lib/data/cards.svelte';
  import type { Nav } from './nav';

  let {
    data,
    plan,
    tree,
    access,
    id,
    nav,
    onback,
    backLabel,
    onapprovals,
  }: {
    data: CardsData;
    plan: PlanDoc;
    tree: Tree;
    access: Access;
    id: string;
    nav: Nav;
    onback: () => void;
    backLabel: string;
    onapprovals?: () => void;
  } = $props();

  const c = $derived(tree.byId.get(id)!);
  const t = $derived(CARD_TYPES[c.type]);
  const ks = $derived(tree.kids(id));
  // The people on a card (on the event's team) keep their own card, but not its money;
  // its team's lead and full editors change everything in it.
  const may = $derived(can(data, plan, tree, access, c));
  const checklist = $derived(listOf(c));
  const fromDept = $derived.by(() => {
    const d = data.deptFor(tree, c);
    const ids = d?.ids.filter((x) => !c.people.some((p) => p.personId === x)) ?? [];
    return d && ids.length ? { name: d.name, ids } : null;
  });
  const mine = $derived(may.mine);
  const full = $derived(may.full);
  const ro = $derived(!may.edit);
  const money = $derived(may.money);
  const path = $derived(tree.path(id));
  // Asking the Treasury for what is owed on the card (and the cards under it).
  const fromTreasury = $derived(tree.paidByTreasury(id));
  const cover = $derived(tree.coveredBy(id));
  const asked = $derived(tree.requestedBelow(id));
  const owed = $derived(tree.unrequested(id));
  const canAsk = $derived(money && (full || mine));
  let asking = $state(false);
  let askMsg = $state('');
  async function ask() {
    asking = true;
    try {
      const rid = await data.request(plan, tree, id, owed);
      askMsg = `Request ${rid} for ${kwachaShort(owed)} sent. It goes through Approvals; once the Treasury pays it, this card shows it paid.`;
    } catch (err) {
      askMsg = `Could not send the request: ${(err as Error).message}`;
    } finally {
      asking = false;
    }
  }
  let sure = $state(false);
  let openDrawer = $state(false);

  const copy = (x: Card): Card => ({ ...x, d: { ...x.d }, people: x.people.map((p) => ({ ...p })) });
  function upd(mut: (x: Card) => void, label?: string) {
    const after = copy(c);
    mut(after);
    void data.save(plan, c, after, label);
  }
  function setField(k: string, v: string | number | boolean | undefined) {
    upd((x) => {
      if (k === 'due') x.due = typeof v === 'string' && v ? v : null;
      else if (k === 'start' && x.type === 'program') x.time = typeof v === 'string' && v ? v : null;
      else if (v === undefined || v === '' || v === false) delete x.d[k];
      else x.d[k] = v;
    });
  }
  const val = (k: string) => tree.valueOf(c, k);
  const fok = (f: Field) => fieldShown(c, f) && (money || !/\(K\)/.test(f.l));
  const top = $derived(t.fields.filter((f) => (f.req || f.top) && fok(f)));
  const opt = $derived(t.fields.filter((f) => !f.req && !f.top && fok(f)));
  const DUE: Partial<Record<CardType, string>> = { general: 'due', works: 'finishD', purchase: 'due', permit: 'due' };
  const fromBelow = (f: Field) => f.t === 'date' && DUE[c.type] === f.k && ks.length > 0 && !!tree.derivedDue(id);

  /** A programme item's time that follows from the items beside it ('' when typed in, or not known). */
  const worked = (f: Field) =>
    c.type === 'program' && (f.k === 'start' ? !c.time : f.k === 'end' && !c.d.end) ? String(val(f.k) ?? '') : '';

  const showPay = $derived(money && (t.pay || c.paid > 0));
  const cost = $derived(tree.cost(c));
  const r = $derived(tree.roll(id));
  const status = $derived(c.done ? 'Done' : c.started ? 'In progress' : 'Not started');

  // People on the card: the first leads (or is responsible); the rest help.
  const isProg = $derived(c.type === 'program');
  const first = $derived(isProg ? 'leads this item' : 'is responsible');
  function addPerson(name: string, personId: string | null) {
    if (!name.trim() || c.people.some((p) => normName(p.name) === normName(name))) return;
    upd((x) =>
      x.people.push({
        id: crypto.randomUUID().slice(0, 8),
        personId,
        name,
        confirmed: '',
        needsT: false,
        tAmt: null,
      }),
    );
  }
  const phoneFor = (name: string, personId: string | null) => data.phoneFor(name, personId);

  // Reminder: the next date on the card, and a ready-written message to each person on it.
  const today = churchDate(Date.now());
  const next = $derived.by((): CardDate | null => {
    const ds = cardDates(c, tree);
    return ds.find((x) => x.date >= today) ?? ds[ds.length - 1] ?? null;
  });
  const targets = $derived.by(() => {
    if (!hasPeople(c.type))
      return [{ name: c.title, phone: String(c.d.phone ?? '') || phoneFor(c.title, (c.d.personId as string) ?? null) }];
    return named(c).map((p) => ({ name: p.name, phone: phoneFor(p.name, p.personId) }));
  });
  let copied = $state('');
  async function copyMsg(text: string, who: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = `Message copied. Send it to ${who}.`;
    } catch {
      copied = `Could not copy. The message is: ${text}`;
    }
  }

  // Meals counted on the rota under the same event (for a Refreshments card).
  const meals = $derived(
    c.type === 'refreshments' ? tree.cards.filter((x) => x.type === 'person' && x.d.meal && !x.done).length : 0,
  );
  const typeHelp: Record<CardType, string> = {
    general: 'For groupings and simple tasks: a due date, and a cost if it has one.',
    program: 'A start and end time and who is leading. The leader’s name shows beside the title.',
    person: 'The card’s name is the person’s name. Tick “Meal needed” to count them in Refreshments.',
    hire: 'Cost is hire amount plus fuel plus transport.',
    purchase: 'Cost is quantity times unit price.',
    works: 'The budget is a ceiling, not a cost. It warns when labour and the cards under it go over.',
    advertising: 'The channel, the date it goes out and who is responsible.',
    speaker: 'The card’s name is the guest’s name. Transport and accommodation count only when ticked.',
    refreshments: 'Cost is number of people times cost per head.',
    permit: 'Stays blocked until the approval status is Approved.',
  };
  let sureAsk = $state(false);
</script>

<button type="button" class="btn sm" onclick={onback}>← {backLabel}</button>
<p class="crumb">
  <button type="button" onclick={() => nav.details(plan.id, null)}>{plan.title}</button>
  {#each path as p (p.id)}
    / <button type="button" onclick={() => nav.details(plan.id, p.id)}>{p.title}</button>
  {/each}
  / {c.title}
</p>

<div class="page" data-testid="card-page">
  {#if hasPeople(c.type)}
    {#if !ro}<p class="saves">Changes are saved as you make them.</p>{/if}
    <input
      class="titlein"
      type="text"
      value={c.title}
      aria-label="Card name"
      disabled={ro}
      maxlength="200"
      onchange={(e) => {
        const v = e.currentTarget.value.trim();
        if (v) upd((x) => (x.title = v));
      }}
    />
  {:else}
    <label class="muted" for="f-title">
      {c.type === 'speaker' ? 'Name of the speaker or guest' : 'Name of the person'}
    </label>
    <NamePick
      id="f-title"
      roll={data.roll}
      value={c.title}
      disabled={ro}
      onpick={(n, pid) =>
        n &&
        upd((x) => {
          x.title = n;
          if (pid) x.d.personId = pid;
          else delete x.d.personId;
        })}
    />
  {/if}
  <div class="pills" style="margin-top:0.4rem">
    <Pills {tree} card={c} full onblockers={() => nav.blockers(plan.id, id)} />
  </div>
  <Owned {data} card={c} />
  {#if c.d.stuck}
    <div class="stuckbox" data-testid="stuck" style="margin-top:0.5rem">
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
  {#if !hasPeople(c.type)}
    <div class="links">
      <button type="button" class="btn sm" onclick={() => nav.who(c.title)}>All cards for {c.title} ›</button>
    </div>
  {/if}

  <div class="grid two" style="margin-top:0.8rem">
    <div class="fld">
      <label for="f-type">Card type</label>
      <select
        id="f-type"
        value={c.type}
        disabled={ro}
        onchange={(e) => {
          const v = e.currentTarget.value as CardType;
          upd((x) => (x.type = v));
        }}
      >
        {#each TYPE_KEYS as k (k)}<option value={k}>{CARD_TYPES[k].label}</option>{/each}
      </select>
    </div>
    <div class="fld">
      <label for="f-status">Status</label>
      <select
        id="f-status"
        value={status}
        disabled={ro}
        onchange={(e) => {
          const v = e.currentTarget.value;
          upd((x) => {
            x.done = v === 'Done';
            x.started = v === 'In progress';
          });
        }}
      >
        <option>Not started</option>
        <option>In progress</option>
        <option>Done</option>
      </select>
    </div>
  </div>

  {#if hasPeople(c.type)}
    <h3>{isProg ? 'Who is leading' : 'Who is responsible'}</h3>
    {#if c.people.length > 1}<p class="muted">The first person {first}. The others are helping.</p>{/if}
    {#each c.people as p, ix (p.id)}
      {@const ph = waNumber(phoneFor(p.name, p.personId))}
      <div class="pbox" data-testid="card-person">
        <div class="phead">
          <span class="ttl">{p.name}</span>
          <span class="pills">
            {#if data.awayOn(p.personId, plan.date)}<span class="pill bad">Away on the day</span>{/if}
            {#if !attendOn(c) && p.confirmed === 'Yes'}<span class="pill ok">Said yes</span>{/if}
            {#if !attendOn(c) && p.confirmed === 'No'}<span class="pill bad">Said no</span>{/if}
            <span class="pill {ix === 0 ? 'ok' : ''}">
              {ix === 0 ? (isProg ? 'Leading' : 'Responsible') : 'Helping'}
            </span>
          </span>
        </div>
        {#if access.team && p.personId && !(p.personId in plan.members)}
          <div class="ask">
            <span class="muted">{firstName(p.name)} can’t see this in the app yet.</span>
            <button type="button" class="btn sm" onclick={() => data.letSee(plan, [p.personId!])}>
              Let them see their cards
            </button>
          </div>
        {/if}
        {#if attendOn(c)}
          <div class="grid two" style="margin-top:0.5rem">
            <div class="fld">
              <label for="p-{p.id}-conf">Attendance confirmed</label>
              <select
                id="p-{p.id}-conf"
                value={p.confirmed}
                disabled={ro && p.personId !== data.me}
                onchange={(e) => {
                  const v = e.currentTarget.value;
                  upd((x) => (x.people[ix]!.confirmed = v));
                }}
              >
                {#each CONFIRM as o (o)}<option value={o}>{o || 'Choose'}</option>{/each}
              </select>
            </div>
            <div class="fld">
              <label class="chk">
                <input
                  type="checkbox"
                  checked={p.needsT}
                  disabled={ro}
                  onchange={(e) => {
                    const v = e.currentTarget.checked;
                    upd((x) => (x.people[ix]!.needsT = v));
                  }}
                />Needs transport money
              </label>
            </div>
            {#if p.needsT && money}
              <div class="fld">
                <label for="p-{p.id}-t">Transport amount (K)</label>
                <input
                  id="p-{p.id}-t"
                  type="number"
                  min="0"
                  step="any"
                  inputmode="decimal"
                  value={p.tAmt ?? ''}
                  disabled={ro}
                  onchange={(e) => {
                    const v = e.currentTarget.value;
                    upd((x) => (x.people[ix]!.tAmt = v === '' ? null : Math.max(0, Number(v) || 0)));
                  }}
                />
              </div>
            {/if}
          </div>
        {/if}
        <div class="foot">
          {#if ix > 0 && !ro}
            <button
              type="button"
              class="btn sm"
              onclick={() => upd((x) => x.people.unshift(x.people.splice(ix, 1)[0]!))}
            >
              {isProg ? 'Make them the leader' : 'Make them responsible'}
            </button>
          {/if}
          {#if ph}
            <a class="pill" href="tel:+{ph}">Call</a>
            <a class="pill" href="https://wa.me/{ph}" target="_blank" rel="noopener">WhatsApp</a>
          {/if}
          <button type="button" class="btn sm" onclick={() => nav.who(p.name)}>Their cards ›</button>
          {#if !ro}
            <button
              type="button"
              class="btn sm danger"
              aria-label="Remove {p.name}"
              onclick={() => upd((x) => x.people.splice(ix, 1))}
            >
              Remove
            </button>
          {/if}
        </div>
      </div>
    {/each}
    {#if !ro}
      <div class="fld" style="margin-top:0.6rem">
        <label for="padd">
          {c.people.length ? 'Add a helper' : isProg ? 'Add the person leading' : 'Add the person responsible'}
        </label>
        <NamePick id="padd" roll={data.roll} clearOnPick first={fromDept} onpick={addPerson} />
      </div>
      <div class="fld" style="margin-top:0.6rem">
        <label for="pneed">People needed in all (optional)</label>
        <input
          id="pneed"
          type="number"
          inputmode="numeric"
          min="0"
          max="20"
          style="max-width:7rem"
          value={c.d.need ?? ''}
          onchange={(e) => {
            const n = Math.min(20, Math.max(0, Math.floor(Number(e.currentTarget.value) || 0)));
            upd((x) => {
              if (n) x.d.need = n;
              else delete x.d.need;
            });
          }}
        />
        {#if placesLeft(c)}
          <p class="muted" style="margin:0.3rem 0 0">
            {placesLeft(c)}
            {placesLeft(c) === 1 ? 'place is' : 'places are'} open: anyone who can see this card can take one in the app (Planner,
            under “Help wanted”).
            <a
              class="btn sm"
              href="https://wa.me/?text={encodeURIComponent(linked(wantedText(c, plan, placesLeft(c)), plan.id, c.id))}"
              target="_blank"
              rel="noopener"
            >
              Share on WhatsApp
            </a>
          </p>
        {/if}
      </div>
      {#if !isProg && c.people.length && c.d.attend !== true}
        <label class="chk">
          <input
            type="checkbox"
            checked={c.d.askFirst === true}
            onchange={(e) => setField('askFirst', e.currentTarget.checked)}
          />Ask them first (they answer Yes or No under My jobs)
        </label>
      {/if}
      {#if !isProg && c.people.length}
        <label class="chk">
          <input
            type="checkbox"
            checked={c.d.attend === true}
            onchange={(e) => setField('attend', e.currentTarget.checked)}
          />They need to be there on the day (ask each to confirm)
        </label>
      {/if}
    {/if}
  {/if}

  {#snippet field(f: Field)}
    {@const fid = `f-${f.k}`}
    {@const v = val(f.k)}
    <div class="fld">
      {#if f.t === 'check'}
        <label class="chk">
          <input
            id={fid}
            type="checkbox"
            checked={!!v}
            disabled={ro}
            onchange={(e) => setField(f.k, e.currentTarget.checked)}
          />{f.l}
        </label>
      {:else}
        <label for={fid}>
          {f.l}{#if f.req}<span class="req"> *</span>{/if}
        </label>
        {#if f.t === 'contact'}
          <NamePick
            id={fid}
            roll={data.roll}
            value={String(v ?? '')}
            placeholder={f.ph}
            disabled={ro}
            onpick={(n) => setField(f.k, n)}
          />
        {:else if f.t === 'select'}
          <select id={fid} value={String(v ?? '')} disabled={ro} onchange={(e) => setField(f.k, e.currentTarget.value)}>
            {#each f.o ?? [] as o (o)}<option value={o}>{o || 'Choose'}</option>{/each}
          </select>
        {:else if f.t === 'money' || f.t === 'pct'}
          <input
            id={fid}
            type="number"
            min="0"
            max={f.t === 'pct' ? 100 : undefined}
            step="any"
            inputmode="decimal"
            placeholder="0"
            value={v ?? ''}
            disabled={ro || (!full && /\(K\)/.test(f.l))}
            onchange={(e) => {
              const x = e.currentTarget.value;
              const n = Number(x);
              setField(
                f.k,
                x === '' || !Number.isFinite(n) || n < 0 ? undefined : f.t === 'pct' ? Math.min(100, n) : n,
              );
            }}
          />
          {#if f.k === 'qty' && !num(c.d.qty) && qtyFromTitle(c.title) && !ro}
            <button type="button" class="btn sm use" onclick={() => setField('qty', qtyFromTitle(c.title)!)}>
              Use {qtyFromTitle(c.title)}
            </button>
          {/if}
        {:else}
          <input
            id={fid}
            type={f.t}
            placeholder={f.ph}
            value={String(worked(f) ? '' : (v ?? ''))}
            disabled={ro || fromBelow(f)}
            maxlength="200"
            onchange={(e) => setField(f.k, e.currentTarget.value.trim())}
          />
          {#if fromBelow(f)}<small class="muted">Taken from the latest date among the cards under this one.</small>{/if}
          {#if worked(f)}
            <small class="muted">
              {worked(f)}, {f.k === 'start' ? 'when the item before it ends' : 'when the next item starts'}. Type a time
              to change it.
            </small>
          {/if}
          {#if f.t === 'tel' && waNumber(String(v ?? ''))}
            <div class="links">
              <a class="pill" href="tel:+{waNumber(String(v))}">Call</a>
              <a class="pill" href="https://wa.me/{waNumber(String(v))}" target="_blank" rel="noopener">WhatsApp</a>
            </div>
          {/if}
        {/if}
      {/if}
    </div>
  {/snippet}

  {#if top.length}
    <h3>{c.type === 'general' ? 'When and how much' : 'Needed before the day'}</h3>
    <div class="grid two">
      {#each top as f (f.k)}{@render field(f)}{/each}
    </div>
  {/if}

  {#if showPay}
    <h3>Payment</h3>
    <div class="grid">
      <div class="fld">
        <label for="f-paid">Amount paid (K)</label>
        <input
          id="f-paid"
          type="number"
          min="0"
          step="any"
          inputmode="decimal"
          placeholder="0"
          value={c.paid || ''}
          disabled={!full}
          onchange={(e) => {
            const n = Number(e.currentTarget.value);
            upd((x) => (x.paid = Number.isFinite(n) && n > 0 ? n : 0));
          }}
        />
      </div>
    </div>
    <div class="sum">
      <div><span>Cost of this card</span><b>{kwachaShort(cost)}</b></div>
      <div><span>Paid</span><b>{kwachaShort(c.paid + fromTreasury)}</b></div>
      {#if fromTreasury}<div><span>of which paid by the Treasury</span><b>{kwachaShort(fromTreasury)}</b></div>{/if}
      <div><span>Balance</span><b>{kwachaShort(Math.max(cost - c.paid - fromTreasury, 0))}</b></div>
      <div>
        <span>Payment status</span><b>
          {cost > 0 ? (c.paid <= 0 ? 'Not paid' : c.paid < cost ? 'Part-paid' : 'Paid') : 'Nothing to pay yet'}
        </b>
      </div>
    </div>
    {#if c.paid + fromTreasury > cost && cost > 0}<div class="hint">
        The amount paid is more than the cost of this card.
      </div>{/if}
  {/if}

  {#if ks.length && money}
    <div class="sum">
      <div><span>Committed, with cards below</span><b>{kwachaShort(r.cost)}</b></div>
      <div><span>Paid</span><b>{kwachaShort(r.paid)}</b></div>
      <div><span>Balance</span><b>{kwachaShort(r.bal)}</b></div>
      <div>
        <span>Still to sort out</span><b>
          {tree.walk(id).filter((k) => tree.blockers(tree.byId.get(k)!).length).length} cards
        </b>
      </div>
    </div>
  {/if}
  {#if c.type === 'works' && num(c.d.budget) > 0 && r.cost > num(c.d.budget) && money}
    <div class="hint bad">
      Over budget by {kwachaShort(r.cost - num(c.d.budget))}. Committed is {kwachaShort(r.cost)} against a ceiling of
      {kwachaShort(num(c.d.budget))}.
    </div>
  {/if}
  {#if meals}
    <div class="hint {num(c.d.people) && num(c.d.people) < meals ? 'bad' : ''}">
      {meals}
      {meals === 1 ? 'rota member needs a meal' : 'rota members need meals'} in {plan.title}.
      {#if num(c.d.people) < meals && !ro}
        <button type="button" class="btn sm" onclick={() => setField('people', meals)}>
          Use {meals} as the headcount
        </button>
      {/if}
    </div>
  {/if}

  {#if money}
    <h3>Money request</h3>
    <div data-testid="money-request">
      {#if askMsg}<div class="hint ok" role="status">{askMsg}</div>{/if}
      {#if cover}<p class="muted">Covered by the money request on “{cover.title}”.</p>{/if}
      {#if asked > 0}
        <p class="muted">
          {kwachaShort(asked)} has been asked of the Treasury for this card{ks.length ? ' and the cards under it' : ''} and
          is waiting for approval or payment.
        </p>
      {/if}
      {#if owed > 0 && canAsk}
        <!-- It goes to the Treasury at once, so it asks once more: a second tap sends it. -->
        <button
          type="button"
          class="btn btn-primary sm"
          disabled={asking}
          onclick={() => (sureAsk ? ((sureAsk = false), ask()) : (sureAsk = true))}
          onblur={() => (sureAsk = false)}
        >
          {#if sureAsk}
            Sure? Send {kwachaShort(owed)} to the Treasury
          {:else}
            Request {kwachaShort(owed)}{ks.length ? ' for this card and everything under it' : ' for this card'}
          {/if}
        </button>
      {:else if !cover && !asked && owed <= 0}
        <p class="muted">Nothing is owed on this card{ks.length ? ' or under it' : ''}.</p>
      {/if}
      {#if (asked > 0 || cover || askMsg) && onapprovals}
        <button type="button" class="btn sm" onclick={onapprovals}>Open Approvals ›</button>
      {/if}
    </div>
  {/if}

  {#if opt.length}
    <details class="drawer" bind:open={openDrawer}>
      <summary>More details</summary>
      <div>
        <p class="muted">{typeHelp[c.type]}</p>
        <div class="grid">
          {#each opt as f (f.k)}{@render field(f)}{/each}
        </div>
      </div>
    </details>
  {/if}
  <details class="drawer" open={checklist.length > 0}>
    <summary>
      List{checklist.length ? ` · ${checklist.filter((i) => i.done).length} of ${checklist.length} ticked` : ''}
    </summary>
    <div>
      <p class="muted">Things to pack or steps to take, ticked off as they are done. No need for a card each.</p>
      <Checklist {data} {plan} card={c} edit={may.edit} />
    </div>
  </details>
  <details class="drawer">
    <summary>Reminder{next ? ` · ${longDate(next.date)}` : ''}</summary>
    <div>
      <div class="grid">
        <div class="fld">
          <label for="f-remindOn">Remind on</label>
          <input
            id="f-remindOn"
            type="date"
            value={String(c.d.remindOn ?? '')}
            disabled={ro}
            onchange={(e) => setField('remindOn', e.currentTarget.value)}
          />
        </div>
        <div class="fld">
          <label for="f-remindNote">What to remember</label>
          <input
            id="f-remindNote"
            type="text"
            placeholder="Collect the deposit"
            value={String(c.d.remindNote ?? '')}
            disabled={ro}
            maxlength="200"
            onchange={(e) => setField('remindNote', e.currentTarget.value.trim())}
          />
        </div>
      </div>
      <div class="links">
        {#if !targets.length}
          <span class="muted">Add the person responsible to send them a WhatsApp reminder.</span>
        {/if}
        {#each targets as w, wi (wi)}
          {@const n = waNumber(w.phone)}
          {@const msg = linked(nudgeText(c, plan.title, next, w.name), plan.id, c.id)}
          {#if n}
            <a class="pill" href="https://wa.me/{n}?text={encodeURIComponent(msg)}" target="_blank" rel="noopener">
              Remind {firstName(w.name)} on WhatsApp
            </a>
            <a class="pill" href="sms:+{n}?&body={encodeURIComponent(msg)}">By SMS</a>
          {:else}
            <span class="pill">{w.name} has no phone number on the roll</span>
          {/if}
          <button type="button" class="btn sm" onclick={() => copyMsg(msg, w.name)}>
            Copy message for {firstName(w.name)}
          </button>
        {/each}
      </div>
      {#if copied}<p class="muted" role="status">{copied}</p>{/if}
    </div>
  </details>
  <details class="drawer">
    <summary>
      Notes{#if c.notes}<small> · {c.notes}</small>{/if}
    </summary>
    <div>
      <textarea
        rows="3"
        aria-label="Notes"
        placeholder="Anything else worth recording"
        value={c.notes ?? ''}
        disabled={ro && !c.people.some((p) => p.personId === data.me)}
        maxlength="500"
        onchange={(e) => {
          const v = e.currentTarget.value;
          upd((x) => (x.notes = v.trim() || null));
        }}></textarea>
    </div>
  </details>
  <details class="drawer">
    <summary>Quotes, receipts and photos</summary>
    <div>
      <Attachments
        uid={data.uid}
        collectionPath="plans/{plan.id}/tasks/{id}/files"
        storagePrefix="plans/{plan.id}/{id}"
        canAdd={full || mine}
        labels={['Quotation', 'Receipt', 'Photo']}
        title="Quotes, receipts and photos"
      />
    </div>
  </details>
  <details class="drawer">
    <summary>Team and access</summary>
    <div>
      <TeamSection {data} {plan} {tree} {access} card={c} {nav} />
    </div>
  </details>

  {#if ks.length || c.type !== 'program'}
    <h3>{ks.length ? 'Cards under this one' : 'No cards under this one yet'}</h3>
  {/if}
  {#each ks as k (k)}
    {@const x = tree.byId.get(k)!}
    {@const st = stateOf(x, tree, today)}
    <button type="button" class="btn lrow" onclick={() => nav.details(plan.id, k)}>
      <span class="ttl">{x.title}<small>{CARD_TYPES[x.type].label}</small></span>
      <span class="pill {st.tone}">{st.text}</span>
    </button>
  {/each}
  {#if full}
    {#if c.type === 'program'}
      <!-- (The item that comes next: after this one, not inside it.) -->
      <AddCard
        key="d-{id}"
        defType="program"
        next
        roll={data.roll}
        onadd={(title, type, pid) =>
          void data.add(plan, c.parentId, title, type, pid ? { d: { personId: pid } } : {}, c.id)}
      />
    {:else}
      <AddCard
        key="d-{id}"
        defType={c.role === 'programme' ? 'program' : 'general'}
        roll={data.roll}
        onadd={(title, type, pid) => void data.add(plan, id, title, type, pid ? { d: { personId: pid } } : {})}
      />
    {/if}
  {/if}

  {#if access.edit}
    <div class="foot">
      <MoveCard {data} {plan} {tree} card={c} {nav} />
      {#if !sure}
        <button type="button" class="btn small danger" onclick={() => (sure = true)}>Delete card</button>
      {:else}
        {@const n = tree.walk(id).length}
        <span>
          {n
            ? `Delete this card and the ${n} under it? This can’t be undone.`
            : 'Delete this card? This can’t be undone.'}
        </span>
        <button
          type="button"
          class="btn danger"
          onclick={() => {
            const parent = c.parentId;
            void data.remove(plan, id);
            nav.details(plan.id, parent);
          }}
        >
          Delete
        </button>
        <button type="button" class="btn" onclick={() => (sure = false)}>Keep</button>
      {/if}
    </div>
  {/if}
</div>
