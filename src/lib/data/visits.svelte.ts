/* eslint-disable svelte/prefer-svelte-reactivity -- maps here are built fresh and replaced whole on each snapshot. */
/**
 * Visits and calls for the visitation team: the roll and the last six months of
 * attendance (to know who to visit), and the visits planned and done.
 * Planning and feedback go through the outbox, so they work offline.
 */
import { collection, onSnapshot, query, where, type Firestore, type Unsubscribe } from 'firebase/firestore';
import { addDays, churchDate } from '../../../shared/attendance';
import type { How, Mark, Outcome, RollPerson } from '../../../shared/visits';
import { mergeTargets, onRoll } from '../../../shared/people';
import type { SyncEngine } from '../sync/engine';
import { rollUsable } from './roll';
import { requestNumber } from '../../../shared/expenses';
import { checkLines, moneyTotal, visitPurpose, type MoneyLine } from '../../../shared/visitBudget';
import { routing } from '../treasury';
import type { Role } from '../../../shared/roles';
import { notifyOthers } from '../push';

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
  /** Money for the visit (to the Treasury) and things that are not money (to the Deacons). */
  budget: MoneyLine[];
  expenseId: string | null;
  needs: string | null;
  helpId: string | null;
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
  money?: MoneyLine[];
  needs?: string;
  /** Who asks the Treasury (the planner's name, as the roll has it). */
  requesterName?: string;
}

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);

export class VisitsData {
  people = $state<(RollPerson & { phone: string | null })[]>([]);
  marks = $state<Mark[]>([]);
  visits = $state<Visit[]>([]);
  ready = $state(false);
  private stops: Unsubscribe[] = [];
  // A merged duplicate's attendance counts for the record it joined.
  private merged = new Map<string, string>();
  private rawMarks: Mark[] = [];
  private remark() {
    this.marks = this.rawMarks.map((m) => ({ ...m, personId: this.merged.get(m.personId) ?? m.personId }));
  }

  constructor(
    db: Firestore,
    private readonly sync: SyncEngine,
    /** Whoever plans visits (for where their money requests go). */
    private readonly roles: readonly Role[] = [],
  ) {
    const today = churchDate(Date.now());
    this.stops.push(
      onSnapshot(collection(db, 'people'), { includeMetadataChanges: true }, (snap) => {
        if (!rollUsable(snap)) return;
        this.merged = mergeTargets(
          new Map(snap.docs.filter((d) => d.get('mergedInto')).map((d) => [d.id, String(d.get('mergedInto'))])),
        );
        this.remark();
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
        (snap) => {
          this.rawMarks = snap.docs.map((d) => ({
            personId: String(d.get('personId') ?? ''),
            date: String(d.get('serviceDate') ?? ''),
            state: String(d.get('state') ?? ''),
            reason: s(d.get('reason')),
          }));
          this.remark();
        },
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
              budget: (Array.isArray(d.get('budget')) ? (d.get('budget') as Record<string, unknown>[]) : []).map(
                (l): MoneyLine => ({
                  kind: l.kind === 'transport' || l.kind === 'funeral' ? l.kind : 'other',
                  note: typeof l.note === 'string' ? l.note : '',
                  amount: Number(l.amount) || 0,
                }),
              ),
              expenseId: s(d.get('expenseId')),
              needs: s(d.get('needs')),
              helpId: s(d.get('helpId')),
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
    const money = (p.money ?? []).filter((l) => l.amount > 0 || l.note.trim());
    const problem = checkLines(money);
    if (problem) throw new Error(problem);
    const needs = p.needs?.trim().slice(0, 500) || null;
    const when = `${p.date}${p.time ? ` ${p.time}` : ''}`;
    // Money: one request to the Treasury, line by line in its purpose.
    let expenseId: string | null = null;
    if (money.length) {
      expenseId = requestNumber(churchDate(Date.now()));
      await this.sync.submit({
        path: `expenseRequests/${expenseId}`,
        data: {
          purpose: visitPurpose(p.name, money),
          amount: moneyTotal(money),
          neededBy: p.date,
          department: 'Care',
          fund: null,
          requesterName: (p.requesterName || p.who).trim().slice(0, 120),
          date: churchDate(Date.now()),
          // Transport alone is a routine expense; anything else goes by the usual rules.
          ...(await routing(
            moneyTotal(money),
            money.every((l) => l.kind === 'transport') ? 'Transport refund' : 'Other',
            this.roles,
          )),
          status: 'submitted',
        },
        byFields: ['requestedBy'],
        stamp: ['createdAt'],
        label: `Expense request ${expenseId}`,
      });
      notifyOthers('expense', expenseId);
    }
    // Things that are not money: to the Deacons.
    let helpId: string | null = null;
    if (needs) {
      helpId = crypto.randomUUID();
      await this.sync.submit({
        path: `careRequests/${helpId}`,
        data: {
          personId: p.personId,
          name: p.name.slice(0, 120),
          kind: 'help',
          body: `For the care visit on ${when} (${p.who.trim()}): ${needs}`.slice(0, 2000),
          private: false,
        },
        byFields: ['by'],
        stamp: ['createdAt'],
        label: `Help for the visit to ${p.name}`,
      });
      notifyOthers('care', helpId);
    }
    await this.sync.submit({
      path: `careVisits/${crypto.randomUUID()}`,
      data: {
        budget: money.map((l) => ({ kind: l.kind, note: l.note.trim().slice(0, 120) || null, amount: l.amount })),
        expenseId,
        needs,
        helpId,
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
