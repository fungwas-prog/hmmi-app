/**
 * Visits and calls for the visitation team: the roll and the last six months of
 * attendance (to know who to visit), and the visits planned and done.
 * Planning and feedback go through the outbox, so they work offline.
 */
import { collection, onSnapshot, query, where, type Firestore, type Unsubscribe } from 'firebase/firestore';
import { addDays, churchDate } from '../../../shared/attendance';
import type { How, Mark, Outcome, RollPerson } from '../../../shared/visits';
import { onRoll } from '../../../shared/people';
import type { SyncEngine } from '../sync/engine';
import { rollUsable } from './roll';

export interface Visit {
  id: string;
  personId: string;
  name: string;
  how: How;
  date: string;
  time: string | null;
  who: string;
  reason: string | null;
  requestId: string | null;
  status: 'planned' | 'done' | 'cancelled';
  outcome: Outcome | null;
  feedback: string | null;
  doneDate: string | null;
}

export interface Plan {
  personId: string;
  name: string;
  how: How;
  date: string;
  time: string;
  who: string;
  reason: string;
  requestId?: string | null;
}

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);

export class VisitsData {
  people = $state<(RollPerson & { phone: string | null })[]>([]);
  marks = $state<Mark[]>([]);
  visits = $state<Visit[]>([]);
  ready = $state(false);
  private stops: Unsubscribe[] = [];

  constructor(
    db: Firestore,
    private readonly sync: SyncEngine,
  ) {
    const today = churchDate(Date.now());
    this.stops.push(
      onSnapshot(collection(db, 'people'), { includeMetadataChanges: true }, (snap) => {
        if (!rollUsable(snap)) return;
        this.people = snap.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d) => ({
            id: d.id,
            name: String(d.get('name') ?? ''),
            kind: d.get('kind') === 'visitor' ? ('visitor' as const) : ('member' as const),
            status: String(d.get('status') ?? 'active'),
            phone: s(d.get('phone')),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        this.ready = true;
      }),
      onSnapshot(
        query(collection(db, 'attendance'), where('serviceDate', '>=', addDays(today, -182))),
        (snap) =>
          (this.marks = snap.docs.map((d) => ({
            personId: String(d.get('personId') ?? ''),
            date: String(d.get('serviceDate') ?? ''),
            state: String(d.get('state') ?? ''),
            reason: s(d.get('reason')),
          }))),
        () => {},
      ),
      onSnapshot(
        collection(db, 'careVisits'),
        (snap) =>
          (this.visits = snap.docs
            .map((d) => ({
              id: d.id,
              personId: String(d.get('personId') ?? ''),
              name: String(d.get('name') ?? ''),
              how: (d.get('how') as How) ?? 'home',
              date: String(d.get('date') ?? ''),
              time: s(d.get('time')),
              who: String(d.get('who') ?? ''),
              reason: s(d.get('reason')),
              requestId: s(d.get('requestId')),
              status: (d.get('status') as Visit['status']) ?? 'planned',
              outcome: (s(d.get('outcome')) as Outcome | null) ?? null,
              feedback: s(d.get('feedback')),
              doneDate: s(d.get('doneDate')),
            }))
            .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))),
        () => {},
      ),
    );
  }

  phoneOf = (personId: string) => this.people.find((p) => p.id === personId)?.phone ?? null;

  async plan(p: Plan) {
    await this.sync.submit({
      path: `careVisits/${crypto.randomUUID()}`,
      data: {
        personId: p.personId,
        name: p.name.slice(0, 120),
        how: p.how,
        date: p.date,
        time: p.time || null,
        who: p.who.trim().slice(0, 200),
        reason: p.reason.trim().slice(0, 200) || null,
        requestId: p.requestId ?? null,
        status: 'planned',
      },
      byFields: ['createdBy'],
      stamp: ['createdAt'],
      label: `Plan a visit to ${p.name}`,
    });
  }

  async done(v: Visit, outcome: Outcome, doneDate: string, feedback: string, followUp: string) {
    await this.sync.submit({
      path: `careVisits/${v.id}`,
      data: {
        status: 'done',
        outcome,
        doneDate,
        feedback: feedback.trim().slice(0, 1000) || null,
        followUp: followUp || null,
      },
      merge: true,
      stamp: ['updatedAt'],
      label: `Feedback on the visit to ${v.name}`,
    });
    // A follow-up becomes a new planned visit.
    if (followUp)
      await this.plan({
        personId: v.personId,
        name: v.name,
        how: v.how,
        date: followUp,
        time: v.time ?? '',
        who: v.who,
        reason: 'Follow-up',
      });
  }

  async cancel(v: Visit) {
    await this.sync.submit({
      path: `careVisits/${v.id}`,
      data: { status: 'cancelled' },
      merge: true,
      stamp: ['updatedAt'],
      label: `Cancel the visit to ${v.name}`,
    });
  }

  close() {
    for (const st of this.stops) st();
    this.stops = [];
  }
}
