<script lang="ts">
  import { listeners } from '../../lib/listeners';
  import Icon from '../../lib/Icon.svelte';
  /** Home's Today card: today's service (or the next one this week) and who is on duty. Elders keep the rota. */
  import { doc, onSnapshot } from 'firebase/firestore';
  import { getDb } from '../../lib/firebase';
  import { syncFor } from '../../lib/sync/index.svelte';
  import Modal from '../../lib/Modal.svelte';
  import { churchDate, DEFAULT_MEETINGS, type Meeting } from '../../../shared/attendance';
  import { DUTY_ROLES, dutyList, myDuties, nextServices, type NextService } from '../../../shared/duties';

  import { lookUpRota } from '../../lib/rota';

  let { uid, elder, name }: { uid: string; elder: boolean; name: string } = $props();

  const today = churchDate(Date.now());
  let meetings = $state<Meeting[]>(DEFAULT_MEETINGS);
  let duties = $state<Record<string, Record<string, string>>>({});
  let editing = $state<NextService | null>(null);
  let form = $state<{ role: string; names: string }[]>([]);
  const stops = listeners();
  const svcStops = listeners();

  const services = $derived(nextServices(meetings, today));
  const when = (d: string) =>
    d === today
      ? 'Today'
      : new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', {
          weekday: 'long',
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        });

  void getDb().then((db) =>
    stops.push(
      onSnapshot(
        doc(db, 'config', 'meetings'),
        (snap) => {
          const m = snap.get('meetings') as Meeting[] | undefined;
          if (Array.isArray(m) && m.length) meetings = m;
        },
        () => {},
      ),
    ),
  );
  let turn = 0;
  $effect(() => {
    const ids = services.map((s) => s.id);
    svcStops.clear();
    const mine = ++turn;
    void getDb().then((db) => {
      // (The services have changed again meanwhile: that turn opens its own.)
      if (mine !== turn) return;
      for (const id of ids)
        svcStops.push(
          onSnapshot(
            doc(db, 'duties', id),
            (d) => (duties = { ...duties, [id]: (d.get('duties') as Record<string, string> | undefined) ?? {} }),
            () => {},
          ),
        );
    });
  });

  function open(s: NextService) {
    const cur = duties[s.id] ?? {};
    form = [...new Set([...DUTY_ROLES, ...Object.keys(cur)])].map((role) => ({ role, names: cur[role] ?? '' }));
    editing = s;
    note = '';
    // A new rota starts filled in, for the Elder to check.
    if (!Object.keys(cur).length) void suggest(s);
  }
  let note = $state('');
  let looking = $state(false);
  /** Fills the empty duties from the department lists and the earlier rotas of this service. */
  async function suggest(s: NextService) {
    looking = true;
    try {
      const set = Object.fromEntries(form.map((f) => [f.role, f.names]));
      const found = await lookUpRota(s.date, s.meeting.name, set);
      if (editing?.id !== s.id) return;
      form = form.map((f) => (f.names.trim() ? f : { ...f, names: found[f.role] ?? '' }));
      note = Object.keys(found).length
        ? 'Suggested from the department lists and earlier services, whoever served longest ago first. Check the names, then save.'
        : 'No suggestions yet: they come from the department lists (Roles) and the rotas you save here.';
    } catch {
      note = 'Could not look up suggestions without the internet.';
    } finally {
      looking = false;
    }
  }
  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!editing) return;
    const map = Object.fromEntries(
      form
        .filter((f) => f.role.trim() && f.names.trim())
        .slice(0, 20)
        .map((f) => [f.role.trim().slice(0, 40), f.names.trim().slice(0, 200)]),
    );
    const sync = await syncFor(uid);
    await sync.submit({
      path: `duties/${editing.id}`,
      data: { date: editing.date, meeting: editing.meeting.name, duties: map },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Duties for ${editing.meeting.name}`,
    });
    duties = { ...duties, [editing.id]: map };
    editing = null;
  }
</script>

{#each services as s (s.id)}
  {@const list = dutyList(duties[s.id] ?? {})}
  {@const mine = myDuties(duties[s.id] ?? {}, name)}
  {#if list.length || elder}
    <section class="today" aria-label="{when(s.date)}: {s.meeting.name}" data-testid="today-card">
      <h2>{when(s.date)} · {s.meeting.name}</h2>
      {#if mine.length}<p class="mine"><Icon name="star" size={18} /> You are on duty: {mine.join(', ')}</p>{/if}
      {#if list.length}
        <dl>
          {#each list as [role, names] (role)}
            <dt>{role}</dt>
            <dd>{names}</dd>
          {/each}
        </dl>
      {:else}
        <p class="muted">Nobody is on the rota yet.</p>
      {/if}
      {#if elder}<button class="link" onclick={() => open(s)}>
          <Icon name="edit" size={18} />
          {list.length ? 'Edit' : 'Set'} who is on duty
        </button>{/if}
    </section>
  {/if}
{/each}

{#if editing}
  <Modal title="On duty · {editing.meeting.name}, {when(editing.date)}" onclose={() => (editing = null)}>
    <form class="form" onsubmit={save}>
      {#if note}<p class="muted" role="status">{note}</p>{/if}
      {#each form as f, i (i)}
        <label class="stack">
          {#if i < DUTY_ROLES.length}{f.role}{:else}<input
              bind:value={f.role}
              placeholder="Duty"
              maxlength="40"
              aria-label="Duty"
            />{/if}
          <input
            bind:value={f.names}
            maxlength="200"
            autocomplete="off"
            placeholder="Names"
            aria-label="{f.role || 'Duty'}: names"
          />
        </label>
      {/each}
      <button type="button" class="link" onclick={() => (form = [...form, { role: '', names: '' }])}>
        + Another duty
      </button>
      {#if form.some((f) => !f.names.trim())}
        <button type="button" class="link" disabled={looking} onclick={() => suggest(editing!)}>
          {looking ? 'Looking…' : 'Suggest names for the empty ones'}
        </button>
      {/if}
      <div class="actions">
        <button type="button" class="btn" onclick={() => (editing = null)}>Cancel</button>
        <button class="btn btn-primary">Save</button>
      </div>
    </form>
  </Modal>
{/if}

<style>
  .today {
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-left: 4px solid var(--c-brand);
    border-radius: var(--radius-lg);
    padding: 0.85rem 1.1rem;
    box-shadow: var(--shadow-sm);
  }
  h2 {
    margin: 0 0 0.4rem;
    font-size: var(--text-lg);
  }
  .mine {
    margin: 0 0 0.4rem;
    font-weight: 700;
    color: var(--c-ok);
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 0.8rem;
    margin: 0;
  }
  dt {
    color: var(--c-muted);
  }
  dd {
    margin: 0;
  }
  .muted {
    color: var(--c-muted);
    margin: 0;
  }
  .link {
    border: 0;
    background: none;
    color: var(--c-brand);
    text-decoration: underline;
    padding: 0.4rem 0 0;
    cursor: pointer;
  }
</style>
