/* eslint-disable svelte/prefer-svelte-reactivity -- maps here are built fresh and replaced whole on each snapshot. */
/**
 * Data for the Register: the roll, and attendance for the weeks on screen.
 * Only the weeks shown are fetched; Firestore keeps them on the phone after.
 */
import { collection, doc, onSnapshot, query, where, type Firestore, type Unsubscribe } from 'firebase/firestore';
import { DEFAULT_MEETINGS, weekStart, type AwayReason, type Meeting } from '../../../shared/attendance';
import { mergeTargets, onRoll } from '../../../shared/people';
import { toActivity } from '../../../shared/activities';
import { isElder, type Role } from '../../../shared/roles';
import type { SyncEngine } from '../sync/engine';
import { notifyOthers } from '../push';

export interface RegisterPerson {
  id: string;
  name: string;
  knownAs: string | null;
  kind: 'member' | 'visitor';
  active: boolean;
  familyId: string | null;
}

/** For one week: who was present, and who was away (with the reason). */
export interface WeekMarks {
  present: Set<string>;
  away: Map<string, AwayReason>;
  /** The day it was held, where the week's records are all of one day (an event's own date). */
  date: string;
}

export class RegisterData {
  people = $state<RegisterPerson[]>([]);
  meetings = $state<Meeting[]>(DEFAULT_MEETINGS);
  /** Activities (one-offs and Planner events), one entry per name, newest first. */
  activities = $state<Meeting[]>([]);
  /** Week start (Sunday) -> marks, for the chosen meeting. */
  weeks = $state<Map<string, WeekMarks>>(new Map());
  ready = $state(false);
  /** Family id -> name, for the family view. */
  families = $state<Map<string, string>>(new Map());
  /** People with an open visit request (that this account can see). */
  asked = $state<Set<string>>(new Set());
  private stops: Unsubscribe[] = [];
  private rangeStop: Unsubscribe | null = null;
  // A merged duplicate's attendance counts for the record it was merged into.
  private merged = new Map<string, string>();
  private raw: { slug: string; date: string; personId: string; state: string; reason: AwayReason | null }[] = [];
  private slug = '';

  constructor(
    private readonly db: Firestore,
    private readonly sync: SyncEngine | null = null,
    private readonly uid = '',
    private readonly roles: readonly Role[] = [],
  ) {}

  start() {
    this.stops.push(
      onSnapshot(collection(this.db, 'people'), (snap) => {
        this.merged = mergeTargets(
          new Map(snap.docs.filter((d) => d.get('mergedInto')).map((d) => [d.id, String(d.get('mergedInto'))])),
        );
        this.rebuild();
        this.people = snap.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d) => ({
            id: d.id,
            name: String(d.get('name') ?? ''),
            knownAs: (d.get('knownAs') as string) || null,
            kind: d.get('kind') === 'visitor' ? ('visitor' as const) : ('member' as const),
            active: (d.get('status') ?? 'active') === 'active',
            familyId: d.get('familyId') ?? null,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        this.ready = true;
      }),
      onSnapshot(
        collection(this.db, 'families'),
        (snap) => (this.families = new Map(snap.docs.map((d) => [d.id, String(d.get('name') ?? '')]))),
        () => {},
      ),
      onSnapshot(
        // Elders see every request; ushers and deacons the ones they sent.
        isElder(this.roles)
          ? query(collection(this.db, 'careRequests'), where('kind', '==', 'visit'))
          : query(collection(this.db, 'careRequests'), where('kind', '==', 'visit'), where('by', '==', this.uid)),
        (snap) =>
          (this.asked = new Set(
            snap.docs.filter((d) => d.get('status') !== 'done').map((d) => String(d.get('personId'))),
          )),
        () => {},
      ),
      onSnapshot(
        doc(this.db, 'config', 'meetings'),
        (snap) => {
          const list = snap.get('meetings') as Meeting[] | undefined;
          if (Array.isArray(list) && list.length > 0) this.meetings = list;
        },
        () => {},
      ),
      onSnapshot(
        collection(this.db, 'activities'),
        (snap) => {
          const all = snap.docs.map((d) => toActivity(d.id, d.data())).sort((a, b) => b.date.localeCompare(a.date));
          const bySlug = new Map<string, Meeting>();
          for (const a of all) if (!bySlug.has(a.slug)) bySlug.set(a.slug, { name: a.name, slug: a.slug, days: [] });
          this.activities = [...bySlug.values()];
        },
        () => {},
      ),
    );
  }

  /** Watches attendance for one meeting between two dates (inclusive). */
  watch(meetingSlug: string, from: string, to: string) {
    this.rangeStop?.();
    this.rangeStop = onSnapshot(
      query(collection(this.db, 'attendance'), where('serviceDate', '>=', from), where('serviceDate', '<=', to)),
      (snap) => {
        this.slug = meetingSlug;
        this.raw = snap.docs
          .filter((d) => String(d.get('serviceId') ?? '').endsWith(`~${meetingSlug}`))
          .map((d) => ({
            slug: meetingSlug,
            date: String(d.get('serviceDate')),
            personId: String(d.get('personId')),
            state: String(d.get('state')),
            reason: (d.get('reason') as AwayReason | null) ?? null,
          }));
        this.rebuild();
      },
    );
  }

  /** The weeks' marks from the records (a merged duplicate's under the record it joined). */
  private rebuild() {
    const weeks = new Map<string, WeekMarks>();
    for (const r of this.raw) {
      if (r.slug !== this.slug) continue;
      const w = weekStart(r.date);
      if (!weeks.has(w)) weeks.set(w, { present: new Set(), away: new Map(), date: r.date });
      const marks = weeks.get(w)!;
      if (marks.date !== r.date) marks.date = '';
      const p = this.merged.get(r.personId) ?? r.personId;
      if (r.state === 'present') {
        marks.present.add(p);
        marks.away.delete(p);
      } else if (r.state === 'away' && r.reason && !marks.present.has(p)) marks.away.set(p, r.reason);
    }
    this.weeks = weeks;
  }

  /** Asks the visitation team to call or visit someone who has stopped coming. */
  async askVisit(person: RegisterPerson, note: string) {
    if (!this.sync) return;
    this.asked = new Set([...this.asked, person.id]);
    const id = crypto.randomUUID();
    await this.sync.submit({
      path: `careRequests/${id}`,
      data: {
        personId: person.id,
        name: person.name.slice(0, 120),
        kind: 'visit',
        body: note.slice(0, 2000),
        private: false,
      },
      byFields: ['by'],
      stamp: ['createdAt'],
      label: `Visit for ${person.name}`,
    });
    notifyOthers('care', id);
  }

  stop() {
    this.rangeStop?.();
    for (const s of this.stops) s();
    this.stops = [];
  }
}
