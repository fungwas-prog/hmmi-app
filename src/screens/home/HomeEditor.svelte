<script lang="ts" module>
  export type Kind = 'notes' | 'announcement' | 'event';
  export type Values = Record<string, string | boolean | null>;
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from '../../lib/Modal.svelte';
  import { serviceId, serviceOn, slugify, takesAttendance, type Meeting } from '../../../shared/attendance';
  import { lastGathering } from '../../../shared/activities';

  let {
    kind,
    id = null,
    initial = {},
    today,
    meetings,
    departments,
    onsave,
    onremove,
    onclose,
  }: {
    kind: Kind;
    /** The document being edited, or null for a new one. */
    id?: string | null;
    initial?: Values;
    today: string;
    meetings: Meeting[];
    departments: string[];
    onsave: (path: string, data: Values) => Promise<void>;
    onremove?: (path: string) => Promise<void>;
    onclose: () => void;
  } = $props();

  const TITLE: Record<Kind, string> = {
    notes: 'Service notes',
    announcement: 'Announcement',
    event: 'Upcoming programme',
  };
  const COLLECTION: Record<Kind, string> = { notes: 'serviceNotes', announcement: 'announcements', event: 'events' };

  // Starting values; the Elder edits them from here.
  const v = $state<Values>(
    untrack(() => ({
      // Notes are written on the day of a service or in the days after it.
      date: kind === 'notes' ? (lastGathering(meetings, today)?.date ?? today) : today,
      service: lastGathering(meetings, today)?.name ?? 'Sabbath Service',
      leadersOnly: false,
      ...initial,
    })),
  );
  let leadersOnly = $state(untrack(() => initial.leadersOnly === true));
  let error = $state('');
  let busy = $state(false);
  let confirmRemove = $state(false);

  /** The service follows the date (one held any day stays as chosen). */
  function follow() {
    const on = serviceOn(meetings.filter(takesAttendance), String(v.date ?? ''));
    if (on && meetings.find((m) => m.name === v.service)?.days.length) v.service = on.name;
  }
  const text = (k: string) => (typeof v[k] === 'string' ? (v[k] as string).trim() : '') || null;

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    let path: string;
    let data: Values;
    if (kind === 'notes') {
      if (!text('date')) return void (error = 'Choose the date of the service');
      const service = text('service') ?? 'Sabbath Service';
      // A note belongs to one service on one day, as attendance does.
      path = `serviceNotes/${id ?? serviceId(text('date')!, slugify(service))}`;
      data = {
        date: text('date'),
        service,
        sermonTitle: text('sermonTitle'),
        preacher: text('preacher'),
        readings: text('readings'),
        bigIdea: text('bigIdea'),
        takeaways: text('takeaways'),
        prayerPoints: text('prayerPoints'),
        announcements: text('announcements'),
        notes: text('notes'),
        leadersOnly,
      };
    } else if (kind === 'announcement') {
      if (!text('title')) return void (error = 'Give it a title');
      if (text('showFrom') && text('showUntil') && text('showFrom')! > text('showUntil')!)
        return void (error = '“Show until” comes before “Show from”');
      path = `announcements/${id ?? `AN-${crypto.randomUUID().slice(0, 8)}`}`;
      data = {
        title: text('title'),
        body: text('body'),
        department: text('department'),
        showFrom: text('showFrom') ?? today,
        showUntil: text('showUntil'),
        eventDate: text('eventDate'),
        eventTime: text('eventTime'),
        venue: text('venue'),
        contact: text('contact'),
        status: 'published',
      };
    } else {
      if (!text('title')) return void (error = 'Give it a title');
      if (!text('date')) return void (error = 'Choose the date');
      if (text('endDate') && text('endDate')! < text('date')!) return void (error = 'It ends before it starts');
      path = `events/${id ?? crypto.randomUUID().slice(0, 8)}`;
      data = {
        title: text('title'),
        date: text('date'),
        startTime: text('startTime'),
        endDate: text('endDate') ?? text('date'),
        endTime: text('endTime'),
        location: text('location'),
        description: text('description'),
      };
    }
    busy = true;
    try {
      await onsave(path, data);
      onclose();
    } catch (err) {
      error = `Could not save: ${(err as Error).message}`;
      busy = false;
    }
  }

  async function remove() {
    if (!id || !onremove) return;
    if (!confirmRemove) return void (confirmRemove = true);
    busy = true;
    try {
      await onremove(`${COLLECTION[kind]}/${id}`);
      onclose();
    } catch (err) {
      error = `Could not remove: ${(err as Error).message}`;
      busy = false;
    }
  }
</script>

<Modal title="{id ? 'Edit' : 'New'} {TITLE[kind].toLowerCase()}" {onclose}>
  <form class="form" onsubmit={save}>
    {#if kind === 'notes'}
      <div class="grid">
        <label>Date <input type="date" bind:value={v.date} required disabled={!!id} onchange={follow} /></label>
        <label>
          Service
          <select bind:value={v.service} disabled={!!id}>
            {#each meetings as m (m.slug)}<option>{m.name}</option>{/each}
          </select>
        </label>
      </div>
      <label class="stack">Sermon title <input bind:value={v.sermonTitle} maxlength="200" autocomplete="off" /></label>
      <label class="stack">Preacher(s) <input bind:value={v.preacher} maxlength="200" autocomplete="off" /></label>
      <label class="stack">
        Readings
        <input bind:value={v.readings} maxlength="500" autocomplete="off" placeholder="e.g. John 10:27; Psalms 23:6" />
      </label>
      <label class="stack">
        The big idea (optional)
        <textarea bind:value={v.bigIdea} rows="2" maxlength="600" placeholder="The message in one or two sentences"
        ></textarea>
      </label>
      <label class="stack">
        Key takeaways (optional, one per line)
        <textarea bind:value={v.takeaways} rows="3" maxlength="2000"></textarea>
      </label>
      <label class="stack">
        Prayer points (one per line)
        <textarea bind:value={v.prayerPoints} rows="4" maxlength="3000"></textarea>
      </label>
      <label class="stack">
        Programme and notes
        <span class="hint">
          Type or paste them as they are. Headings, lists and Bible references are set out for reading.
        </span>
        <textarea bind:value={v.notes} rows="6" maxlength="8000"></textarea>
      </label>
      <label class="check"><input type="checkbox" bind:checked={leadersOnly} /> For leaders only</label>
    {:else if kind === 'announcement'}
      <label class="stack">Title <input bind:value={v.title} maxlength="120" autocomplete="off" required /></label>
      <label class="stack">Details <textarea bind:value={v.body} rows="3" maxlength="2000"></textarea></label>
      <div class="grid">
        <label>
          Department
          <input bind:value={v.department} list="home-depts" maxlength="80" autocomplete="off" />
        </label>
        <datalist id="home-depts">
          {#each departments as d (d)}<option value={d}></option>{/each}
        </datalist>
        <label>Show from <input type="date" bind:value={v.showFrom} /></label>
        <label>Show until <input type="date" bind:value={v.showUntil} /></label>
        <label>Event date (optional) <input type="date" bind:value={v.eventDate} /></label>
        <label>Time <input type="time" bind:value={v.eventTime} /></label>
        <label>Venue <input bind:value={v.venue} maxlength="120" autocomplete="off" /></label>
        <label>Contact <input bind:value={v.contact} maxlength="120" autocomplete="off" /></label>
      </div>
    {:else}
      <label class="stack">Title <input bind:value={v.title} maxlength="120" autocomplete="off" required /></label>
      <div class="grid">
        <label>Starts <input type="date" bind:value={v.date} required /></label>
        <label>At <input type="time" bind:value={v.startTime} /></label>
        <label>Ends <input type="date" bind:value={v.endDate} /></label>
        <label>At <input type="time" bind:value={v.endTime} /></label>
      </div>
      <label class="stack">Place <input bind:value={v.location} maxlength="120" autocomplete="off" /></label>
      <label class="stack">Details <textarea bind:value={v.description} rows="3" maxlength="2000"></textarea></label>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      {#if id && onremove && kind !== 'notes'}
        <button type="button" class="btn no" disabled={busy} onclick={remove}>
          {confirmRemove ? 'Sure? Remove' : 'Remove'}
        </button>
        <span class="grow"></span>
      {/if}
      <button type="button" class="btn" onclick={onclose}>Cancel</button>
      <button class="btn btn-primary" disabled={busy}>Save</button>
    </div>
  </form>
</Modal>

<style>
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
  textarea {
    width: 100%;
  }
  .grow {
    flex: 1;
  }
  .no {
    color: var(--c-bad);
  }
  .error {
    color: var(--c-bad);
  }
</style>
