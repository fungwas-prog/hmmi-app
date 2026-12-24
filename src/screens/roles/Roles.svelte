<script lang="ts">
  import { backTabs } from '../../lib/backTabs.svelte';
  import Icon from '../../lib/Icon.svelte';
  import { onDestroy } from 'svelte';
  import { collection, deleteDoc, doc, onSnapshot, type Unsubscribe } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import { rollUsable } from '../../lib/data/roll';
  import Modal from '../../lib/Modal.svelte';
  import { churchDate } from '../../../shared/attendance';
  import { onRoll } from '../../../shared/people';
  import { ROSTER_ROLES, appRoleFor, endingSoon, termState, type RosterEntry } from '../../../shared/roster';

  import AccessSection from '../people/AccessSection.svelte';
  import type { Role } from '../../../shared/roles';

  let { uid, admin = false }: { uid: string; admin?: boolean } = $props();

  const today = churchDate(Date.now());
  const ROLE_LABEL: Record<string, string> = {
    usher: 'Usher',
    deacon: 'Deacon',
    care: 'Care team',
    treasurer: 'Treasurer',
    elder: 'Elder',
  };
  let people = $state<{ id: string; name: string; familyId: string | null }[]>([]);
  // Giving the app access a role needs, right here.
  let giving = $state<{ personId: string; name: string; familyId: string | null; email: string; need: Role } | null>(
    null,
  );
  async function give(e: RosterEntry, need: string) {
    const { getDoc } = await import('firebase/firestore');
    const profile = await getDoc(doc(await getDb(), 'people', e.personId, 'private', 'profile')).catch(() => null);
    const p = people.find((x) => x.id === e.personId);
    giving = {
      personId: e.personId,
      name: nameOf(e.personId),
      familyId: p?.familyId ?? null,
      email: String(profile?.get('email') ?? ''),
      need: need as Role,
    };
  }
  let depts = $state<{ id: string; name: string }[]>([]);
  let roster = $state<RosterEntry[]>([]);
  let appRoles = $state<Record<string, string[]>>({});
  let view = $state<'dept' | 'ending'>('dept');
  // The phone's Back returns to the tab one was on before.
  backTabs(
    () => view,
    (v) => (view = v),
  );
  let showEnded = $state(false);
  let editing = $state<RosterEntry | null>(null);
  let sure = $state('');
  let toast = $state('');
  let error = $state('');
  const stops: Unsubscribe[] = [];

  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const deptName = (id: string) => depts.find((d) => d.id === id)?.name ?? id;
  const soon = $derived(endingSoon(roster, today));
  const byDept = $derived(
    depts
      .map((d) => ({
        ...d,
        entries: roster
          .filter((e) => e.deptId === d.id && (showEnded || termState(e, today) !== 'ended'))
          .sort(
            (a, b) =>
              ROSTER_ROLES.indexOf(a.role ?? 'Member') - ROSTER_ROLES.indexOf(b.role ?? 'Member') ||
              nameOf(a.personId).localeCompare(nameOf(b.personId)),
          ),
      }))
      .filter((d) => d.entries.length),
  );
  const missingAccess = (e: RosterEntry) => {
    if (termState(e, today) === 'ended') return null;
    const need = appRoleFor(deptName(e.deptId), e.role);
    return need && !(appRoles[e.personId] ?? []).includes(need) && !(appRoles[e.personId] ?? []).includes('admin')
      ? need
      : null;
  };

  async function start() {
    const db = await getDb();
    const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
    let fromUsers: Record<string, string[]> = {};
    let fromPending: Record<string, string[]> = {};
    const merge = () => {
      const all: Record<string, string[]> = {};
      for (const src of [fromPending, fromUsers])
        for (const [k, v] of Object.entries(src)) all[k] = [...(all[k] ?? []), ...v];
      appRoles = all;
    };
    stops.push(
      onSnapshot(collection(db, 'people'), { includeMetadataChanges: true }, (snap) => {
        if (!rollUsable(snap)) return;
        people = snap.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d) => ({
            id: d.id,
            name: String(d.get('name') ?? ''),
            familyId: (d.get('familyId') as string | null) ?? null,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
      }),
      onSnapshot(collection(db, 'departments'), (snap) => {
        depts = snap.docs
          .map((d) => ({ id: d.id, name: String(d.get('name') ?? d.id) }))
          .sort((a, b) => a.name.localeCompare(b.name));
      }),
      onSnapshot(collection(db, 'roster'), (snap) => {
        roster = snap.docs.map((d) => ({
          id: d.id,
          personId: String(d.get('personId') ?? ''),
          deptId: String(d.get('deptId') ?? ''),
          role: s(d.get('role')),
          active: d.get('active') !== false,
          start: s(d.get('start')),
          end: s(d.get('end')),
          notes: s(d.get('notes')),
        }));
      }),
      onSnapshot(
        collection(db, 'users'),
        (snap) => {
          fromUsers = {};
          for (const d of snap.docs) if (d.get('personId')) fromUsers[d.get('personId')] = d.get('roles') ?? [];
          merge();
        },
        () => {},
      ),
      onSnapshot(
        collection(db, 'pendingAccess'),
        (snap) => {
          fromPending = {};
          for (const d of snap.docs) if (d.get('personId')) fromPending[d.get('personId')] = d.get('roles') ?? [];
          merge();
        },
        () => {},
      ),
    );
  }
  void start();
  onDestroy(() => stops.forEach((x) => x()));

  function say(t: string) {
    toast = t;
    setTimeout(() => (toast = ''), 2500);
  }
  const short = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  const dates = (e: RosterEntry) =>
    !e.start && !e.end
      ? ''
      : `${e.start ? `From ${short(e.start)}` : 'Until'}${e.end ? `${e.start ? ' to ' : ' '}${short(e.end)}` : ' · no end date'}`;

  async function write(e: RosterEntry, label: string) {
    const sync = await syncFor(uid);
    const { id, ...data } = e;
    await sync.submit({ path: `roster/${id}`, data, byFields: ['updatedBy'], stamp: ['updatedAt'], label });
  }

  // ---- Add / edit ----
  let f = $state({ person: '', dept: '', role: 'Member', start: today, end: '', notes: '' });
  function open(e: RosterEntry | null) {
    error = '';
    editing = e ?? ({ id: '' } as RosterEntry);
    f = {
      person: e ? nameOf(e.personId) : '',
      dept: e?.deptId ?? depts[0]?.id ?? '',
      role: e?.role ?? 'Member',
      start: e ? (e.start ?? '') : today,
      end: e?.end ?? '',
      notes: e?.notes ?? '',
    };
  }
  async function save(ev: SubmitEvent) {
    ev.preventDefault();
    const person = people.find((p) => p.name === f.person.trim());
    if (!person) return void (error = 'Choose the person from the list');
    if (!f.dept) return void (error = 'Choose the department');
    if (f.start && f.end && f.end < f.start) return void (error = 'It ends before it starts');
    const e: RosterEntry = {
      id: editing?.id || `ROS-${crypto.randomUUID().slice(0, 8)}`,
      personId: person.id,
      deptId: f.dept,
      role: f.role || null,
      active: !f.end || f.end >= today,
      start: f.start || null,
      end: f.end || null,
      notes: f.notes.trim() || null,
    };
    await write(e, `${e.role ?? 'Role'} in ${deptName(e.deptId)} for ${person.name}`);
    editing = null;
    say('Saved');
    const need = missingAccess(e);
    if (need)
      say(`Saved. ${person.name} also needs ${ROLE_LABEL[need]} access: tap “Give ${ROLE_LABEL[need]} access”.`);
  }
  async function end(e: RosterEntry) {
    await write({ ...e, end: today, active: false }, `End ${e.role} in ${deptName(e.deptId)}`);
    say('Ended today');
  }
  async function remove(e: RosterEntry) {
    if (sure !== e.id) {
      sure = e.id;
      return say('Tap ✕ again to remove a role entered by mistake');
    }
    sure = '';
    await deleteDoc(doc(await getDb(), 'roster', e.id));
    say('Removed');
  }
  // Ending a role asks once more: a second tap on the same button.
  let sureEnd = $state('');
</script>

{#snippet entry(e: RosterEntry, withDept: boolean)}
  {@const st = termState(e, today)}
  {@const need = missingAccess(e)}
  <div class="entry" data-testid="roster-entry">
    <div class="who">
      <b>{nameOf(e.personId)}</b> · {e.role ?? 'Member'}{withDept ? ` · ${deptName(e.deptId)}` : ''}
      <span class="tag {st}">{st === 'current' ? 'Current' : st === 'upcoming' ? 'Starts later' : 'Ended'}</span>
      {#if dates(e) || e.notes}<div class="muted">{[dates(e), e.notes].filter(Boolean).join(' · ')}</div>{/if}
      {#if need}<div class="warn">
          <Icon name="alert" size={18} /> No {ROLE_LABEL[need]} access in the app yet.
          <button class="btn small" onclick={() => give(e, need)}>Give {ROLE_LABEL[need]} access</button>
        </div>{/if}
    </div>
    <div class="acts">
      <button class="btn small" onclick={() => open(e)}>Edit</button>
      {#if st !== 'ended'}
        <button
          class="btn small"
          onclick={() => (sureEnd === e.id ? (end(e), (sureEnd = '')) : (sureEnd = e.id))}
          onblur={() => (sureEnd = '')}
        >
          {sureEnd === e.id ? 'Sure? End today' : 'End'}
        </button>
      {/if}
      <button class="btn small" aria-label="Remove (entered by mistake)" onclick={() => remove(e)}>
        {sure === e.id ? 'Sure? ✕' : '✕'}
      </button>
    </div>
  </div>
{/snippet}

<section class="roles" aria-labelledby="roles-title">
  <h2 id="roles-title" class="visually-hidden">Roles</h2>
  <div class="bar">
    <div class="segs" role="tablist" aria-label="Show">
      <button role="tab" aria-selected={view === 'dept'} class:on={view === 'dept'} onclick={() => (view = 'dept')}>
        By department
      </button>
      <button
        role="tab"
        aria-selected={view === 'ending'}
        class:on={view === 'ending'}
        onclick={() => (view = 'ending')}
      >
        Ending soon ({soon.length})
      </button>
    </div>
    <button class="btn btn-primary" onclick={() => open(null)}>+ Add a role</button>
  </div>
  <p class="muted">
    A place on the roster does not by itself open screens in the app: Finance needs Treasurer access, Ushers Usher, and
    so on. Where it is missing, the role says so.
  </p>

  {#if view === 'dept'}
    <label class="check"><input type="checkbox" bind:checked={showEnded} /> Show ended roles</label>
    {#each byDept as d (d.id)}
      <section class="panel" aria-label={d.name}>
        <h3>{d.name} ({d.entries.length})</h3>
        {#each d.entries as e (e.id)}{@render entry(e, false)}{/each}
      </section>
    {:else}
      <p class="muted">
        {roster.length
          ? 'Every role on file has ended. Tick “Show ended roles” to see them.'
          : 'Nobody on the roster yet.'}
      </p>
    {/each}
  {:else}
    <section class="panel" aria-labelledby="soon-title">
      <h3 id="soon-title">Roles ending in the next 30 days</h3>
      {#each soon as e (e.id)}{@render entry(e, true)}{:else}<p class="muted">None.</p>{/each}
    </section>
  {/if}
</section>

{#if editing}
  <Modal title={editing.id ? 'Edit role' : 'Add a role'} onclose={() => (editing = null)}>
    <form class="form" onsubmit={save}>
      <label class="stack">
        Person <input bind:value={f.person} list="roles-people" autocomplete="off" placeholder="Start typing a name…" />
      </label>
      <datalist id="roles-people">
        {#each people as p (p.id)}<option value={p.name}></option>{/each}
      </datalist>
      <div class="grid">
        <label>
          Department
          <select bind:value={f.dept}>
            {#each depts as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
          </select>
        </label>
        <label>
          Role
          <select bind:value={f.role}>
            {#each ROSTER_ROLES as r (r)}<option>{r}</option>{/each}
          </select>
        </label>
        <label>From <input type="date" bind:value={f.start} /></label>
        <label>Until (optional) <input type="date" bind:value={f.end} /></label>
      </div>
      <label class="stack">Notes <input bind:value={f.notes} maxlength="300" autocomplete="off" /></label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editing = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

{#if toast}<div class="toast" role="status">{toast}</div>{/if}

{#if giving}
  <Modal title="App access · {giving.name}" onclose={() => (giving = null)}>
    <AccessSection
      personId={giving.personId}
      familyId={giving.familyId}
      email={giving.email}
      name={giving.name}
      {admin}
      want={[giving.need]}
      startOpen
      onsaved={(m) => say(m)}
    />
    <div class="actions">
      <button class="btn" onclick={() => (giving = null)}>Done</button>
    </div>
  </Modal>
{/if}

<style>
  .roles {
    max-width: var(--measure-work);
    margin: 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: space-between;
    align-items: center;
  }
  .panel {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.75rem 1rem;
  }
  .panel h3 {
    margin: 0 0 0.25rem;
    font-size: var(--text-lg);
  }
  .entry {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.5rem 0;
    border-top: 1px solid var(--c-border);
  }
  .who {
    flex: 1 1 16rem;
  }
  .acts {
    display: flex;
    gap: 0.4rem;
    align-items: start;
  }
  .small {
    min-height: 40px;
    padding: 0 0.75rem;
  }
  .tag {
    font-size: var(--text-sm);
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    margin-left: 0.25rem;
    border: 1px solid currentColor;
  }
  .tag.current {
    color: var(--c-ok);
  }
  .tag.upcoming {
    color: var(--c-brand);
  }
  .tag.ended {
    color: var(--c-muted);
  }
  .warn {
    color: var(--c-wait);
    font-size: var(--text-sm);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: var(--tap);
  }
  .check input {
    width: 22px;
    height: 22px;
  }
  .muted {
    color: var(--c-muted);
    font-size: var(--text-sm);
    margin: 0.2rem 0;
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
    max-width: calc(100% - 1.5rem);
    padding: 0.6rem 1rem;
    border-radius: var(--radius);
    background: var(--c-text);
    color: var(--c-bg);
  }
</style>
