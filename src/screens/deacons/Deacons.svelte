<script lang="ts">
  import Loading from '../../lib/Loading.svelte';
  import Empty from '../../lib/Empty.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { onDestroy, untrack } from 'svelte';
  import { collection, doc, getDoc, getDocs, onSnapshot, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import Attachments from '../../lib/Attachments.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { kwacha, parseAmount } from '../../../shared/finance';
  import { requestNumber, STATUS_LABEL, type RequestStatus } from '../../../shared/expenses';
  import {
    ASSET_FILTERS,
    CATEGORIES,
    CONDITIONS,
    assetNumber,
    needsAttention,
    summary,
    type Asset,
    type AssetFilter,
    type Condition,
    conditionOf,
  } from '../../../shared/assets';
  import { has, isAdmin, isElder, type Role } from '../../../shared/roles';
  import { routing } from '../../lib/treasury';

  let { uid, roles, personId, name }: { uid: string; roles: Role[]; personId: string; name: string } = $props();

  const today = churchDate(Date.now());
  const can = $derived(has(roles, 'deacon') || isAdmin(roles));
  let assets = $state<Asset[]>([]);
  let ready = $state(false);
  let requestStatus = $state<Record<string, RequestStatus>>({});
  let filter = $state<AssetFilter>('all');
  let q = $state('');
  let editing = $state<Asset | null>(null);
  let planning = $state<Asset | null>(null);
  let sure = $state('');
  let photosOf = $state('');
  let toast = $state('');
  let error = $state('');
  let myName = untrack(() => name);
  const stops: Unsubscribe[] = [];

  const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const sum = $derived(summary(assets));
  const shown = $derived(
    assets
      .filter(ASSET_FILTERS[filter])
      .filter(
        (a) =>
          !q.trim() ||
          [a.name, a.category, a.location, a.no, a.notes].join(' ').toLowerCase().includes(q.toLowerCase()),
      )
      .sort(
        (a, b) =>
          Number(needsAttention(b)) - Number(needsAttention(a)) ||
          (a.category ?? '').localeCompare(b.category ?? '') ||
          a.name.localeCompare(b.name),
      ),
  );
  const LABEL: Record<AssetFilter, string> = {
    all: 'All',
    attention: 'Needs attention',
    planned: 'Planned',
    disposed: 'Disposed',
  };

  async function start() {
    const db = await getDb();
    const named = getDoc(doc(db, 'people', personId))
      .then((d) => {
        if (d.get('name')) myName = String(d.get('name'));
      })
      .catch(() => {});
    void named;
    stops.push(
      onSnapshot(
        collection(db, 'assets'),
        (snap) => {
          assets = snap.docs.map((d) => ({
            id: d.id,
            no: String(d.get('no') ?? d.id),
            name: String(d.get('name') ?? ''),
            category: s(d.get('category')),
            location: s(d.get('location')),
            qty: n(d.get('qty')) || 1,
            // (Older and loaded records may hold "needs repair": the same condition.)
            condition: conditionOf(d.get('condition')),
            value: n(d.get('value')),
            acquired: s(d.get('acquired')),
            notes: s(d.get('notes')),
            planAction: (d.get('planAction') as Asset['planAction']) ?? null,
            planCost: n(d.get('planCost')),
            planNeededBy: s(d.get('planNeededBy')),
            planNote: s(d.get('planNote')),
            planStatus: (d.get('planStatus') as Asset['planStatus']) ?? null,
            requestId: s(d.get('requestId')),
          }));
          ready = true;
          // Where each money request has got to (readable by whoever asked, the Treasury and Elders).
          for (const a of assets)
            if (a.requestId)
              void getDoc(doc(db, 'expenseRequests', a.requestId))
                .then((r) => {
                  if (r.exists())
                    requestStatus = { ...requestStatus, [a.requestId!]: r.get('status') as RequestStatus };
                })
                .catch(() => {});
        },
        () => (ready = true),
      ),
    );
  }
  void start();
  onDestroy(() => stops.forEach((x) => x()));

  // A planned repair or replacement as a card on a project (the Planner), with its cost and date.
  const elder = $derived(isElder(roles));
  let toProject = $state('');
  let projects = $state<{ id: string; title: string }[]>([]);
  async function pickProject(a: Asset) {
    toProject = a.id;
    const db = await getDb();
    const snap = await getDocs(collection(db, 'plans')).catch(() => null);
    projects = (snap?.docs ?? [])
      .filter((p) => p.get('kind') === 'project' && !['done', 'cancelled'].includes(String(p.get('status'))))
      .map((p) => ({ id: p.id, title: String(p.get('title') ?? '') }))
      .sort((x, y) => x.title.localeCompare(y.title));
  }
  async function addToProject(a: Asset, planId: string) {
    const plan = projects.find((p) => p.id === planId);
    toProject = '';
    if (!plan || adding) return;
    adding = a.id;
    try {
      await putOnProject(a, plan);
    } finally {
      adding = '';
    }
  }
  let adding = $state('');
  async function putOnProject(a: Asset, plan: { id: string; title: string }) {
    const planId = plan.id;
    const sync = await syncFor(uid);
    const id = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
    const title = `${a.planAction === 'Replace' ? 'Replace' : 'Repair'}: ${a.name}`.slice(0, 200);
    // Already there (a second tap, or put on some time ago)? The card carries the item's number.
    const mark = `(No. ${a.no})`;
    const there = await getDocs(collection(await getDb(), `plans/${planId}/tasks`)).catch(() => null);
    if (there?.docs.some((t) => String(t.get('notes') ?? '').includes(mark)))
      return say(`${a.name} is already on ${plan.title} in the Planner`);
    await sync.submit({
      path: `plans/${planId}/tasks/${id}`,
      data: {
        title,
        type: 'general',
        d: a.planCost > 0 ? { cost: a.planCost } : {},
        people: [],
        whoIds: [],
        whoOthers: [],
        budget: a.planCost > 0 ? a.planCost : null,
        due: a.planNeededBy || null,
        time: null,
        started: false,
        confirmed: false,
        done: false,
        parentId: null,
        // (After the cards already there.)
        order: Math.floor(Date.now() / 1000) % 1_000_000_000,
        notes: `From the Deacons’ list (No. ${a.no})${a.planNote ? `: ${a.planNote}` : ''}`.slice(0, 500),
        status: 'proposed',
      },
      label: `${plan.title}: ${title}`,
    });
    say(`Added to ${plan.title} in the Planner as “${title}”`);
  }

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 2500);
  }

  async function write(a: Asset, label: string) {
    const sync = await syncFor(uid);
    const { id, ...data } = a;
    await sync.submit({
      path: `assets/${id}`,
      data: { ...data, qty: Math.max(1, Math.round(a.qty)) },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label,
    });
  }

  // ---- Item form ----
  let f = $state({
    name: '',
    category: '',
    location: '',
    qty: '1',
    condition: 'Good' as Condition,
    value: '',
    acquired: '',
    notes: '',
  });
  function openItem(a: Asset | null) {
    error = '';
    editing = a ?? ({ id: '' } as Asset);
    f = {
      name: a?.name ?? '',
      category: a?.category ?? '',
      location: a?.location ?? '',
      qty: String(a?.qty ?? 1),
      condition: a?.condition ?? 'Good',
      value: a?.value ? String(a.value) : '',
      acquired: a?.acquired ?? '',
      notes: a?.notes ?? '',
    };
  }
  async function saveItem(e: SubmitEvent) {
    e.preventDefault();
    if (!f.name.trim()) return void (error = 'Enter the name of the item');
    const qty = Math.round(Number(f.qty));
    if (!(qty >= 1)) return void (error = 'Quantity is at least 1');
    const value = f.value.trim() ? parseAmount(f.value) : 0;
    if (value === null) return void (error = 'Enter the value in kwacha, or leave it empty');
    const base = editing?.id ? assets.find((x) => x.id === editing!.id)! : null;
    const a: Asset = {
      id: base?.id ?? crypto.randomUUID().slice(0, 8),
      no: base?.no ?? assetNumber(),
      name: f.name.trim(),
      category: f.category || null,
      location: f.location.trim() || null,
      qty,
      condition: f.condition,
      value,
      acquired: f.acquired || null,
      notes: f.notes.trim() || null,
      planAction: base?.planAction ?? null,
      planCost: base?.planCost ?? 0,
      planNeededBy: base?.planNeededBy ?? null,
      planNote: base?.planNote ?? null,
      planStatus: base?.planStatus ?? null,
      requestId: base?.requestId ?? null,
    };
    await write(a, `Asset ${a.name}`);
    editing = null;
    say('Saved');
  }

  // ---- Repair / replacement plan ----
  let p = $state({ action: 'Repair' as 'Repair' | 'Replace', cost: '', needed: '', note: '' });
  function openPlan(a: Asset) {
    error = '';
    planning = a;
    p = {
      action: a.planAction ?? 'Repair',
      cost: a.planCost ? String(a.planCost) : '',
      needed: a.planNeededBy ?? '',
      note: a.planNote ?? '',
    };
  }
  async function savePlan(e: SubmitEvent) {
    e.preventDefault();
    if (!planning) return;
    const cost = parseAmount(p.cost);
    if (cost === null) return void (error = 'Enter the estimated cost in kwacha');
    await write(
      {
        ...planning,
        planAction: p.action,
        planCost: cost,
        planNeededBy: p.needed || null,
        planNote: p.note.trim() || null,
        planStatus: 'planned',
      },
      `Plan for ${planning.name}`,
    );
    planning = null;
    say('Plan saved');
  }
  async function removePlan() {
    if (!planning) return;
    await write(
      { ...planning, planAction: null, planCost: 0, planNeededBy: null, planNote: null, planStatus: null },
      `Plan for ${planning.name}`,
    );
    planning = null;
    say('Plan removed');
  }

  /** The planned cost goes to the Treasury as a request (approved by the church's rules, then paid). */
  async function toRequest(a: Asset) {
    if (sure !== a.id) {
      sure = a.id;
      return say(`Tap again to ask the Treasury for ${kwacha(a.planCost)}`);
    }
    sure = '';
    const sync = await syncFor(uid);
    const id = requestNumber(today);
    await sync.submit({
      path: `expenseRequests/${id}`,
      data: {
        purpose: `${a.planAction ?? 'Repair'}: ${a.name}${a.planNote ? ` (${a.planNote})` : ''}`.slice(0, 200),
        amount: a.planCost,
        neededBy: a.planNeededBy,
        department: 'Deacons',
        fund: a.planAction === 'Replace' ? 'Equipment' : 'Building & Maintenance',
        requesterName: myName.slice(0, 120),
        date: today,
        ...(await routing(a.planCost, 'Other', roles)),
        status: 'submitted',
      },
      byFields: ['requestedBy'],
      stamp: ['createdAt'],
      label: `Money request ${id}`,
    });
    await write({ ...a, planStatus: 'requested', requestId: id }, `Money request for ${a.name}`);
    say(`Request ${id} sent for approval`);
  }

  async function markDone(a: Asset) {
    await write(
      { ...a, condition: 'Good', planStatus: 'done' },
      `${a.name} ${a.planAction === 'Replace' ? 'replaced' : 'repaired'}`,
    );
    say(`Marked ${a.planAction === 'Replace' ? 'replaced' : 'repaired'} — condition set to Good`);
  }
</script>

<section class="deacons" aria-labelledby="dc-title">
  <h2 id="dc-title" class="visually-hidden">Deacons</h2>
  <div class="kpis">
    <div class="kpi"><span>Items</span><b>{sum.items}</b></div>
    <div class="kpi"><span>Recorded value</span><b>{kwacha(sum.value)}</b></div>
    <div class="kpi"><span>Need attention</span><b class:bad={sum.attention > 0}>{sum.attention}</b></div>
    <div class="kpi"><span>Planned spending</span><b>{kwacha(sum.planned)}</b></div>
  </div>

  <div class="bar">
    <div class="chips" role="tablist" aria-label="Show">
      {#each Object.keys(LABEL) as AssetFilter[] as k (k)}
        <button role="tab" aria-selected={filter === k} class:on={filter === k} onclick={() => (filter = k)}>
          {LABEL[k]} ({assets.filter(ASSET_FILTERS[k]).length})
        </button>
      {/each}
    </div>
    {#if can}<button class="btn btn-primary fab" onclick={() => openItem(null)}>+ Add item</button>{/if}
  </div>
  <input class="search" type="search" bind:value={q} placeholder="Search items, places…" aria-label="Search items" />
  <p class="muted" style="margin:0">
    Practical help people ask of the Deacons (setting up, repairs, transport, cleaning) comes under Care.
  </p>

  {#if !ready}<Loading label="Opening the register…" />{/if}
  {#each shown as a (a.id)}
    <article class="item" data-testid="asset">
      <div class="top">
        <b>{a.name}</b>{#if a.qty > 1}<span class="muted">× {a.qty}</span>{/if}
        <span class="cond c-{a.condition.replace(/\s/g, '').toLowerCase()}">{a.condition}</span>
      </div>
      <p class="muted">
        {[
          a.category,
          a.location && `at ${a.location}`,
          a.value && `${kwacha(a.value)}${a.qty > 1 ? ' each' : ''}`,
          a.acquired && `since ${a.acquired}`,
          a.no && `No. ${a.no}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {#if a.notes}<p>{a.notes}</p>{/if}
      {#if a.planStatus === 'planned' || a.planStatus === 'requested'}
        <p class="plan">
          <Icon name="calendar" size={16} /> <b>{a.planAction}</b> · {kwacha(a.planCost)}{a.planNeededBy
            ? ` · by ${a.planNeededBy}`
            : ''}{a.planNote ? ` — ${a.planNote}` : ''}
          {#if a.planStatus === 'requested'}
            <br /><Icon name="cash" size={16} /> Money request {a.requestId}{a.requestId && requestStatus[a.requestId]
              ? ` · ${STATUS_LABEL[requestStatus[a.requestId]!]}`
              : ''}
          {/if}
        </p>
      {/if}
      {#if photosOf === a.id}
        <Attachments
          {uid}
          collectionPath="assets/{a.id}/photos"
          storagePrefix="assets/{a.id}"
          canAdd={can}
          canRemove={can}
          picturesOnly
          title="Photos of {a.name}"
        />
      {/if}
      <div class="acts">
        <button
          class="btn small"
          onclick={() => (photosOf = photosOf === a.id ? '' : a.id)}
          aria-expanded={photosOf === a.id}
        >
          <Icon name="camera" size={18} /> Photos
        </button>
      </div>
      {#if can}
        <div class="acts">
          <button class="btn small" onclick={() => openItem(a)}><Icon name="edit" size={18} /> Edit</button>
          {#if a.planStatus !== 'requested'}
            <button class="btn small" onclick={() => openPlan(a)}>
              <Icon name="calendar" size={18} />
              {a.planStatus === 'planned' ? 'Change plan' : 'Plan repair / replacement'}
            </button>
          {/if}
          {#if a.planStatus === 'planned' && a.planCost > 0}
            <button class="btn small btn-primary" onclick={() => toRequest(a)}>
              {#if sure === a.id}Tap again to send{:else}<Icon name="cash" size={18} /> Turn into money request{/if}
            </button>
          {/if}
          <!-- An Elder can put a planned repair on a project in the Planner, as a card with its cost. -->
          {#if elder && a.planStatus === 'planned'}
            {#if toProject === a.id}
              <select
                aria-label="Project for {a.name}"
                onchange={(e) => e.currentTarget.value && addToProject(a, e.currentTarget.value)}
              >
                <option value="">{projects.length ? 'Which project?' : 'No project is running'}</option>
                {#each projects as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
              </select>
            {:else}
              <button class="btn small" disabled={adding === a.id} onclick={() => pickProject(a)}>
                <Icon name="planner" size={18} /> Add to a project…
              </button>
            {/if}
          {/if}
          {#if a.planStatus === 'planned' || a.planStatus === 'requested'}
            <button class="btn small" onclick={() => markDone(a)}>
              ✓ {a.planAction === 'Replace' ? 'Replaced' : 'Repaired'}
            </button>
          {/if}
        </div>
      {/if}
    </article>
  {:else}
    {#if ready}
      {#if assets.length}
        <p class="muted">Nothing here.</p>
      {:else}
        <Empty icon="deacons" title="No items yet">
          {#if can}<p>
              Tap “+ Add item” to start the register: chairs, sound system, instruments, Communion ware…
            </p>{/if}
        </Empty>
      {/if}
    {/if}
  {/each}
</section>

{#if editing}
  <Modal title={editing.id ? `Edit ${editing.name}` : 'New item'} onclose={() => (editing = null)}>
    <form class="form" onsubmit={saveItem}>
      <label class="stack">
        Item <input
          bind:value={f.name}
          maxlength="120"
          autocomplete="off"
          placeholder="e.g. Plastic chairs, Mixer (Yamaha MG10)"
        />
      </label>
      <div class="grid">
        <label>
          Category
          <select bind:value={f.category}>
            <option value="">—</option>
            {#each CATEGORIES as c (c)}<option>{c}</option>{/each}
          </select>
        </label>
        <label>Where it is kept <input bind:value={f.location} maxlength="200" autocomplete="off" /></label>
        <label>Quantity <input bind:value={f.qty} inputmode="numeric" /></label>
        <label>
          Condition
          <select bind:value={f.condition}>
            {#each CONDITIONS as c (c)}<option>{c}</option>{/each}
          </select>
        </label>
        <label>Value each (K) <input bind:value={f.value} inputmode="decimal" autocomplete="off" /></label>
        <label>Bought / received <input type="date" bind:value={f.acquired} max={today} /></label>
      </div>
      <label class="stack">
        Notes <input
          bind:value={f.notes}
          maxlength="1000"
          autocomplete="off"
          placeholder="Serial number, donor, what is wrong…"
        />
      </label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editing = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if planning}
  <Modal title="Plan for {planning.name}" onclose={() => (planning = null)}>
    <form class="form" onsubmit={savePlan}>
      <div class="grid">
        <label>
          Plan
          <select bind:value={p.action}><option>Repair</option><option>Replace</option></select>
        </label>
        <label>Estimated cost (K) <input bind:value={p.cost} inputmode="decimal" autocomplete="off" /></label>
        <label>Needed by <input type="date" bind:value={p.needed} min={today} /></label>
      </div>
      <label class="stack">
        Note <input
          bind:value={p.note}
          maxlength="500"
          autocomplete="off"
          placeholder="e.g. 2 quotes: K 450 and K 520"
        />
      </label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        {#if planning.planStatus === 'planned'}
          <button type="button" class="btn" onclick={removePlan}>Remove plan</button>
          <span class="grow"></span>
        {/if}
        <button type="button" class="btn" onclick={() => (planning = null)}>Cancel</button>
        <button class="btn btn-primary">Save plan</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

<style>
  .deacons {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .kpis {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  }
  .kpi {
    display: grid;
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.5rem 0.75rem;
  }
  .kpi span {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .kpi b {
    font-size: var(--text-lg);
  }
  .kpi b.bad {
    color: var(--c-bad);
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .chips button {
    min-height: var(--tap);
    padding: 0 0.9rem;
    border: 1px solid var(--c-border);
    border-radius: 999px;
    background: var(--c-surface);
    cursor: pointer;
  }
  .chips button.on {
    border-color: var(--c-brand);
    background: var(--c-accent);
    font-weight: 600;
  }
  .search {
    min-height: var(--tap);
    padding: 0 0.75rem;
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    background: var(--c-surface);
  }
  .item {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.75rem 1rem;
  }
  .item p {
    margin: 0.25rem 0;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .cond {
    font-size: var(--text-sm);
    padding: 0.1rem 0.6rem;
    border-radius: 999px;
    background: var(--c-ok-bg);
    color: var(--c-ok);
  }
  .c-fair {
    background: var(--c-accent);
    color: var(--c-brand);
  }
  .c-needsrepair {
    background: none;
    border: 1px solid var(--c-wait);
    color: var(--c-wait);
  }
  .c-damaged,
  .c-missing {
    background: none;
    border: 1px solid var(--c-bad);
    color: var(--c-bad);
  }
  .c-disposed {
    background: var(--c-bg);
    color: var(--c-muted);
  }
  .plan {
    padding: 0.4rem 0.6rem;
    border-radius: var(--radius);
    background: var(--c-band);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
  .small {
    min-height: 40px;
    padding: 0 0.75rem;
  }
  .grow {
    flex: 1;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  .error {
    color: var(--c-bad);
  }
  .toast {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(72px + env(safe-area-inset-bottom));
    z-index: 40;
    padding: 0.6rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
</style>
