/* eslint-disable svelte/prefer-svelte-reactivity -- maps here are built fresh and replaced whole on each snapshot. */
/**
 * Data for the Register: the roll, and attendance for the weeks on screen.
 * Only the weeks shown are fetched; Firestore keeps them on the phone after.
 */
import { collection, doc, onSnapshot, query, where, type Firestore, type Unsubscribe } from 'firebase/firestore';
import { DEFAULT_MEETINGS, weekStart, type AwayReason, type Meeting } from '../../../shared/attendance';
import { onRoll } from '../../../shared/people';

export interface RegisterPerson {
  id: string;
  name: string;
  kind: 'member' | 'visitor';
  active: boolean;
  familyId: string | null;
}

/** For one week: who was present, and who was away (with the reason). */
export interface WeekMarks {
  present: Set<string>;
  away: Map<string, AwayReason>;
}

export class RegisterData {
  people = $state<RegisterPerson[]>([]);
  meetings = $state<Meeting[]>(DEFAULT_MEETINGS);
  /** Week start (Sunday) -> marks, for the chosen meeting. */
  weeks = $state<Map<string, WeekMarks>>(new Map());
  ready = $state(false);
  private stops: Unsubscribe[] = [];
  private rangeStop: Unsubscribe | null = null;

  constructor(private readonly db: Firestore) {}

  start() {
    this.stops.push(
      onSnapshot(collection(this.db, 'people'), (snap) => {
        this.people = snap.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d) => ({
            id: d.id,
            name: String(d.get('name') ?? ''),
            kind: d.get('kind') === 'visitor' ? ('visitor' as const) : ('member' as const),
            active: (d.get('status') ?? 'active') === 'active',
            familyId: d.get('familyId') ?? null,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        this.ready = true;
      }),
      onSnapshot(
        doc(this.db, 'config', 'meetings'),
        (snap) => {
          const list = snap.get('meetings') as Meeting[] | undefined;
          if (Array.isArray(list) && list.length > 0) this.meetings = list;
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
        const weeks = new Map<string, WeekMarks>();
        for (const d of snap.docs) {
          const svc = String(d.get('serviceId') ?? '');
          if (!svc.endsWith(`~${meetingSlug}`)) continue;
          const w = weekStart(d.get('serviceDate'));
          if (!weeks.has(w)) weeks.set(w, { present: new Set(), away: new Map() });
          const marks = weeks.get(w)!;
          const p = d.get('personId') as string;
          if (d.get('state') === 'present') marks.present.add(p);
          else if (d.get('state') === 'away' && d.get('reason')) marks.away.set(p, d.get('reason'));
        }
        this.weeks = weeks;
      },
    );
  }

  stop() {
    this.rangeStop?.();
    for (const s of this.stops) s();
    this.stops = [];
  }
}
