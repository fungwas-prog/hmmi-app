/* eslint-disable svelte/prefer-svelte-reactivity -- maps here are built fresh and replaced whole on each snapshot, never mutated in place, so plain Map in $state is reactive. */
/**
 * Live data for Check-In, read from Firestore's cache on the phone first and
 * then kept up to date. After the first visit only changed records travel.
 */
import { collection, doc, onSnapshot, query, where, type Firestore, type Unsubscribe } from 'firebase/firestore';
import { mergeTargets, onRoll } from '../../../shared/people';
import {
  addDays,
  DEFAULT_MEETINGS,
  takesAttendance,
  weekStart,
  type AttendanceState,
  type AwayReason,
  type Meeting,
} from '../../../shared/attendance';
import { rollUsable } from './roll';
import { toActivity, type Activity } from '../../../shared/activities';

export interface Person {
  id: string;
  name: string;
  /** How the church addresses them (Bana Ruth), or null. */
  knownAs: string | null;
  kind: 'member' | 'visitor';
  familyId: string | null;
  familyRole: string | null;
  phone: string | null;
  gender: 'Male' | 'Female' | null;
}

export interface Mark {
  state: AttendanceState;
  reason: AwayReason | null;
  note: string | null;
  tapAt: number;
  /** Still waiting to reach the database. */
  pending: boolean;
}

export class CheckInData {
  people = $state<Person[]>([]);
  /** This service's records, by person id. */
  marks = $state<Map<string, Mark>>(new Map());
  /** Latest date each person was present before this week (for the colour flags). */
  lastSeen = $state<Map<string, string>>(new Map());
  /** The last service before today with attendance: what it was and how many came. */
  lastService = $state<{ name: string; date: string; came: number } | null>(null);
  meetings = $state<Meeting[]>(DEFAULT_MEETINGS);
  /** Activities from yesterday on (ushers' own and Planner events). */
  activities = $state<Activity[]>([]);
  /** True once the roll has come from the phone's copy or the server. */
  ready = $state(false);
  private gotPeople = false;
  private gotMeetings = false;
  /** True while what is shown came only from the phone's copy. */
  fromCache = $state(true);

  private stops: Unsubscribe[] = [];
  private serviceStop: Unsubscribe | null = null;
  // A merged duplicate's attendance counts for the record it was merged into.
  private merged = new Map<string, string>();
  private seenRaw: { personId: string; date: string }[] = [];
  private ws = '';
  private rebuildSeen() {
    const seen = new Map<string, string>();
    for (const r of this.seenRaw) {
      if (r.date >= this.ws) continue;
      const p = this.merged.get(r.personId) ?? r.personId;
      if (!seen.has(p) || seen.get(p)! < r.date) seen.set(p, r.date);
    }
    this.lastSeen = seen;
  }

  constructor(private readonly db: Firestore) {}

  /** Starts watching the roll, the meetings and the last five weeks of attendance. */
  start(today: string) {
    this.stops.push(
      onSnapshot(collection(this.db, 'people'), { includeMetadataChanges: true }, (snap) => {
        if (!rollUsable(snap)) return;
        this.merged = mergeTargets(
          new Map(snap.docs.filter((d) => d.get('mergedInto')).map((d) => [d.id, String(d.get('mergedInto'))])),
        );
        this.rebuildSeen();
        this.people = snap.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d): Person => ({
            id: d.id,
            name: String(d.get('name') ?? ''),
            knownAs: (d.get('knownAs') as string) || null,
            kind: d.get('kind') === 'visitor' ? 'visitor' : 'member',
            familyId: d.get('familyId') ?? null,
            familyRole: d.get('familyRole') ?? null,
            phone: d.get('phone') ?? null,
            gender: d.get('gender') ?? null,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        this.fromCache = snap.metadata.fromCache;
        this.gotPeople = true;
        this.ready = this.gotMeetings;
      }),
      onSnapshot(
        doc(this.db, 'config', 'meetings'),
        (snap) => {
          const list = snap.get('meetings') as Meeting[] | undefined;
          const shown = Array.isArray(list) ? list.filter((m) => !m.hidden && takesAttendance(m)) : [];
          if (shown.length > 0) this.meetings = shown;
          // The roll is shown once the church's own meetings are known too: a check-in made
          // before then would be put down to the standard meeting, not the one meant.
          this.gotMeetings = true;
          this.ready = this.gotPeople;
        },
        () => {
          this.gotMeetings = true;
          this.ready = this.gotPeople;
        },
      ),
    );

    this.stops.push(
      onSnapshot(
        query(collection(this.db, 'activities'), where('date', '>=', addDays(today, -1))),
        (snap) => (this.activities = snap.docs.map((d) => toActivity(d.id, d.data()))),
        () => {},
      ),
    );

    const ws = weekStart(today);
    const from = addDays(ws, -28);
    this.stops.push(
      onSnapshot(query(collection(this.db, 'attendance'), where('serviceDate', '>=', from)), (snap) => {
        this.ws = ws;
        this.seenRaw = snap.docs
          .filter((d) => d.get('state') === 'present')
          .map((d) => ({ personId: String(d.get('personId')), date: String(d.get('serviceDate')) }));
        this.rebuildSeen();
        const held = new Map<string, { name: string; date: string; came: number }>();
        for (const d of snap.docs) {
          const date = String(d.get('serviceDate'));
          if (d.get('state') !== 'present' || date >= today) continue;
          const id = String(d.get('serviceId'));
          const s = held.get(id) ?? { name: String(d.get('meeting') ?? 'Service'), date, came: 0 };
          s.came++;
          held.set(id, s);
        }
        this.lastService =
          [...held.values()].sort((a, b) => b.date.localeCompare(a.date) || b.came - a.came)[0] ?? null;
      }),
    );
  }

  /** Watches one service's records. */
  watchService(serviceId: string) {
    this.serviceStop?.();
    this.marks = new Map();
    this.serviceStop = onSnapshot(
      query(collection(this.db, 'attendance'), where('serviceId', '==', serviceId)),
      { includeMetadataChanges: true },
      (snap) => {
        const marks = new Map<string, Mark>();
        for (const d of snap.docs) {
          marks.set(d.get('personId'), {
            state: d.get('state'),
            reason: d.get('reason') ?? null,
            note: d.get('note') ?? null,
            tapAt: d.get('tapAt')?.toMillis?.() ?? 0,
            pending: d.metadata.hasPendingWrites,
          });
        }
        this.marks = marks;
      },
    );
  }

  stop() {
    this.serviceStop?.();
    for (const s of this.stops) s();
    this.stops = [];
  }
}
