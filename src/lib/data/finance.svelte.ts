/* eslint-disable svelte/prefer-svelte-reactivity -- maps here are built fresh and replaced whole on each snapshot. */
/**
 * What the Treasury sees: the year's receipts and collections, the finance funds,
 * the services, and only the names (and phone, for sending receipts) of people and
 * families. Personal details stay out of reach (the security rules make sure).
 */
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { DEFAULT_MEETINGS, type Meeting } from '../../../shared/attendance';
import { DEFAULT_FUNDS, entryNumber, twinsOf, type Entry, type Fund } from '../../../shared/finance';
import { toActivity, type Activity } from '../../../shared/activities';
import { confirmMoney } from '../confirm';
import { onRoll } from '../../../shared/people';
import type { SyncEngine } from '../sync/engine';
import { toRequest } from './expenses.svelte';
import type { ExpenseRequest } from '../../../shared/expenses';
import { rollUsable } from './roll';
import { refreshProject } from '../projects';
import { refreshTreasury } from '../treasury';
import type { Pledge } from '../../../shared/treasury';
import { notifyOthers } from '../push';

export interface Giver {
  id: string;
  name: string;
  familyId: string | null;
  phone: string | null;
}

export interface NewReceipt {
  date: string;
  fund: string;
  amount: number;
  method: string;
  reference: string;
  service: string;
  note: string;
  personId: string | null;
  giverName: string;
  familyId: string | null;
  asFamily: boolean;
  planId: string | null;
  separate?: boolean;
  /** Paid towards a pledge, if any. */
  pledgeId?: string | null;
}

export interface NewPledge {
  giverName: string;
  personId: string | null;
  familyId: string | null;
  fund: string;
  planId: string | null;
  amount: number;
  date: string;
  note: string;
}

/** A project gifts can be recorded for. */
export interface Project {
  id: string;
  title: string;
  fund: string | null;
  date: string;
  status: string;
}

export interface NewProject {
  title: string;
  date: string;
  fund: string;
  /** The Project lead (any member), who can then build the team. */
  leadId: string | null;
  leadName: string | null;
}

export interface NewCollection {
  date: string;
  fund: string;
  amount: number;
  method: string;
  reference: string;
  service: string;
  note: string;
  countedBy: string;
  verifiedBy: string;
  countedById: string | null;
  verifiedById: string | null;
  planId: string | null;
  /** Different money from an entry that looks the same. */
  separate?: boolean;
}

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
const clean = (t: string) => t.trim() || null;

export class FinanceData {
  people = $state<Giver[]>([]);
  families = $state<Map<string, string>>(new Map());
  funds = $state<Fund[]>(DEFAULT_FUNDS);
  meetings = $state<Meeting[]>(DEFAULT_MEETINGS);
  /** Programmes held besides the regular meetings: Planner events, and those named at Check-In. */
  activities = $state<Activity[]>([]);
  /** Entries by year ('2026' → entries), for the years being looked at. */
  byYear = $state<Map<string, Entry[]>>(new Map());
  /** Every entry still waiting to be confirmed, whatever its week. */
  pending = $state<Entry[]>([]);
  /** Paid expense requests by year of payment. */
  paidByYear = $state<Map<string, ExpenseRequest[]>>(new Map());
  /** Projects (plans of kind 'project'), for gifts given towards one. */
  projects = $state<Project[]>([]);
  /** Pledges, and what approved receipts have brought in against each. */
  pledges = $state<Pledge[]>([]);
  pledgeGot = $state<Record<string, number>>({});
  ready = $state(false);

  private stops: Unsubscribe[] = [];
  private years = new Map<string, Unsubscribe>();
  private justAdded: Entry[] = [];

  constructor(
    private readonly db: Firestore,
    private readonly sync: SyncEngine,
  ) {
    this.stops.push(
      onSnapshot(collection(db, 'people'), { includeMetadataChanges: true }, (snap) => {
        if (!rollUsable(snap)) return;
        this.people = snap.docs
          .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
          .map((d) => ({
            id: d.id,
            name: String(d.get('name') ?? ''),
            familyId: s(d.get('familyId')),
            phone: s(d.get('phone')),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        this.ready = true;
      }),
      onSnapshot(collection(db, 'families'), (snap) => {
        this.families = new Map(snap.docs.map((d) => [d.id, String(d.get('name') ?? d.id)]));
      }),
      onSnapshot(
        doc(db, 'config', 'finance'),
        (snap) => {
          const f = snap.get('funds') as Fund[] | undefined;
          if (Array.isArray(f) && f.length) this.funds = f;
        },
        () => {},
      ),
      onSnapshot(
        doc(db, 'config', 'meetings'),
        (snap) => {
          const m = snap.get('meetings') as Meeting[] | undefined;
          if (Array.isArray(m) && m.length) this.meetings = m;
        },
        () => {},
      ),
      onSnapshot(
        collection(db, 'activities'),
        (snap) => (this.activities = snap.docs.map((d) => toActivity(d.id, d.data()))),
        () => {},
      ),
      onSnapshot(
        collection(db, 'pledges'),
        (snap) =>
          (this.pledges = snap.docs
            .map((d): Pledge => ({
              id: d.id,
              giverName: String(d.get('giverName') ?? ''),
              personId: s(d.get('personId')),
              familyId: s(d.get('familyId')),
              fund: String(d.get('fund') ?? ''),
              planId: s(d.get('planId')),
              amount: Number(d.get('amount') ?? 0),
              date: String(d.get('date') ?? ''),
              note: s(d.get('note')),
              status: d.get('status') === 'closed' ? 'closed' : 'open',
            }))
            .sort((a, b) => b.date.localeCompare(a.date))),
        () => {},
      ),
      onSnapshot(
        query(collection(db, 'contributions'), where('status', '==', 'pending')),
        (snap) =>
          (this.pending = snap.docs
            .map((d) => toEntry(d.id, d.data()))
            .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))),
        () => {},
      ),
      onSnapshot(
        query(collection(db, 'contributions'), where('pledgeId', '>', '')),
        (snap) => {
          const got: Record<string, number> = {};
          for (const d of snap.docs)
            if (d.get('status') === 'approved') {
              const k = String(d.get('pledgeId'));
              got[k] = Math.round(((got[k] ?? 0) + Number(d.get('amount') ?? 0)) * 100) / 100;
            }
          this.pledgeGot = got;
        },
        () => {},
      ),
      onSnapshot(
        query(collection(db, 'plans'), where('kind', '==', 'project')),
        (snap) =>
          (this.projects = snap.docs
            .map((d) => ({
              id: d.id,
              title: String(d.get('title') ?? ''),
              fund: s(d.get('fund')),
              date: String(d.get('date') ?? ''),
              status: String(d.get('status') ?? 'planning'),
            }))
            .sort((a, b) => a.title.localeCompare(b.title))),
        () => {},
      ),
    );
  }

  projectTitle = (id: string | null | undefined) => (id ? this.projects.find((p) => p.id === id)?.title : undefined);

  /** Starts a project from the Treasury (an Elder or its lead plans the rest). Returns its id. */
  async newProject(p: NewProject): Promise<string> {
    const id = crypto.randomUUID().slice(0, 12);
    const lead = p.leadId ? [p.leadId] : [];
    await this.sync.submit({
      path: `plans/${id}`,
      data: {
        kind: 'project',
        fund: p.fund.slice(0, 60) || null,
        title: p.title.trim().slice(0, 120),
        date: p.date || null,
        startTime: null,
        endTime: null,
        location: null,
        description: null,
        team: null,
        status: 'planning',
        open: false,
        show: { programme: 'everyone', tasks: 'team', budget: 'team' },
        members: Object.fromEntries(
          lead.map((pid) => [pid, { name: (p.leadName ?? '').slice(0, 120), role: 'Project lead', rights: ['lead'] }]),
        ),
        memberIds: lead,
      },
      byFields: ['createdBy', 'updatedBy'],
      stamp: ['createdAt', 'updatedAt'],
      label: `Project: ${p.title.trim()}`,
    });
    return id;
  }

  /** Keeps the entries of these years loaded (and up to date). */
  watchYears(years: string[]) {
    for (const y of years) {
      if (this.years.has(y)) continue;
      this.years.set(
        y,
        onSnapshot(
          query(
            collection(this.db, 'contributions'),
            where('date', '>=', `${y}-01-01`),
            where('date', '<=', `${y}-12-31`),
          ),
          (snap) => {
            const next = new Map(this.byYear);
            next.set(
              y,
              snap.docs.map((d) => toEntry(d.id, d.data())),
            );
            this.byYear = next;
          },
          () => {},
        ),
      );
      this.stops.push(
        onSnapshot(
          query(
            collection(this.db, 'expenseRequests'),
            where('paidDate', '>=', `${y}-01-01`),
            where('paidDate', '<=', `${y}-12-31`),
          ),
          (snap) => {
            const next = new Map(this.paidByYear);
            next.set(
              y,
              snap.docs.map((d) => toRequest(d.id, d.data())).filter((r) => r.status === 'paid'),
            );
            this.paidByYear = next;
          },
          () => {},
        ),
      );
    }
  }

  /** Expenses paid from..to (inclusive), newest first. */
  paidBetween(from: string, to: string): ExpenseRequest[] {
    const out: ExpenseRequest[] = [];
    for (const list of this.paidByYear.values())
      for (const r of list) if (r.paidDate && r.paidDate >= from && r.paidDate <= to) out.push(r);
    return out.sort((a, b) => (b.paidDate ?? '').localeCompare(a.paidDate ?? ''));
  }

  /** Entries dated from..to (inclusive), newest first. */
  between(from: string, to: string): Entry[] {
    const out: Entry[] = [];
    for (const list of this.byYear.values()) for (const e of list) if (e.date >= from && e.date <= to) out.push(e);
    return out.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }

  personName = (id: string) => this.people.find((p) => p.id === id)?.name;
  familyName = (id: string) => this.families.get(id);

  /** Who an entry is from, as shown in lists and receipts. */
  who(e: Entry): string {
    if (e.kind === 'collection') return `Collection – ${e.service ?? ''}`.trim();
    if (e.asFamily && e.familyId) return this.familyName(e.familyId) ?? e.giverName ?? 'Family';
    return (e.personId && this.personName(e.personId)) || e.giverName || '—';
  }

  async addReceipt(r: NewReceipt): Promise<string> {
    const id = entryNumber('receipt', r.date);
    const data = {
      kind: 'receipt',
      date: r.date,
      fund: r.fund,
      amount: r.amount,
      currency: 'ZMW',
      method: r.method,
      reference: clean(r.reference),
      service: clean(r.service),
      note: clean(r.note),
      personId: r.personId,
      giverName: clean(r.giverName),
      familyId: r.asFamily ? r.familyId : null,
      asFamily: r.asFamily,
      ...(r.planId ? { planId: r.planId } : {}),
      ...(r.separate ? { separate: true } : {}),
      ...(r.pledgeId ? { pledgeId: r.pledgeId } : {}),
      status: 'pending',
    };
    this.justAdded.push(toEntry(id, data));
    await this.sync.submit({
      path: `contributions/${id}`,
      data,
      byFields: ['createdBy'],
      stamp: ['createdAt'],
      label: `Receipt ${id}`,
    });
    notifyOthers('money', id);
    if (r.planId) void refreshProject(r.planId, `contributions/${id}`);
    void refreshTreasury();
    return id;
  }

  /** A pledge: money promised, counted against as receipts come in. */
  async addPledge(p: NewPledge): Promise<string> {
    const id = `PL-${p.date.slice(0, 4)}-${crypto.randomUUID().slice(0, 8)}`;
    await this.sync.submit({
      path: `pledges/${id}`,
      data: {
        giverName: p.giverName.trim().slice(0, 120),
        personId: p.personId,
        familyId: p.familyId,
        fund: p.fund,
        planId: p.planId,
        amount: p.amount,
        date: p.date,
        note: clean(p.note),
        status: 'open',
      },
      byFields: ['createdBy'],
      stamp: ['createdAt'],
      label: `Pledge: ${p.giverName}`,
    });
    void refreshTreasury();
    return id;
  }

  /** Change what a pledge promises, or close it (no more is expected). */
  async updatePledge(p: Pledge, change: { amount?: number; note?: string | null; status?: 'open' | 'closed' }) {
    await this.sync.submit({
      path: `pledges/${p.id}`,
      data: {
        giverName: p.giverName,
        personId: p.personId,
        familyId: p.familyId,
        fund: p.fund,
        planId: p.planId,
        amount: change.amount ?? p.amount,
        date: p.date,
        note: change.note === undefined ? p.note : change.note,
        status: change.status ?? p.status,
      },
      merge: true,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Pledge: ${p.giverName}`,
    });
    void refreshTreasury();
  }

  async addCollection(c: NewCollection): Promise<string> {
    const id = entryNumber('collection', c.date);
    const data = {
      kind: 'collection',
      date: c.date,
      fund: c.fund,
      amount: c.amount,
      currency: 'ZMW',
      method: c.method,
      reference: clean(c.reference),
      service: clean(c.service),
      note: clean(c.note),
      countedBy: clean(c.countedBy),
      verifiedBy: clean(c.verifiedBy),
      ...(c.countedById ? { countedById: c.countedById } : {}),
      ...(c.verifiedById ? { verifiedById: c.verifiedById } : {}),
      ...(c.planId ? { planId: c.planId } : {}),
      ...(c.separate ? { separate: true } : {}),
      status: 'pending',
    };
    this.justAdded.push(toEntry(id, data));
    await this.sync.submit({
      path: `contributions/${id}`,
      data,
      byFields: ['createdBy'],
      stamp: ['createdAt'],
      label: `Collection ${id}`,
    });
    notifyOthers('money', id);
    if (c.planId) void refreshProject(c.planId, `contributions/${id}`);
    void refreshTreasury();
    return id;
  }

  /** Services and programmes named on entries for a date (the next entry is likely from the same). */
  servicesOn(date: string): string[] {
    const all = [...this.pending, ...[...this.byYear.values()].flat(), ...this.justAdded];
    return all.filter((e) => e.date === date && e.service && e.status !== 'rejected').map((e) => e.service!);
  }

  /** An entry already here (not voided) for the same money, if any: another's first. */
  sameAs(e: Omit<Parameters<typeof twinsOf>[0], 'id'>, uid: string): Entry | null {
    const known = [...this.pending, ...[...this.byYear.values()].flat()];
    // What was entered a moment ago may not be in the lists yet.
    const fresh = this.justAdded.filter((x) => !known.some((k) => k.id === x.id));
    const all = [...known, ...fresh.map((x) => ({ ...x, createdBy: uid }))];
    // The project is chosen last, so it is not compared.
    const same = all.filter((x) => twinsOf({ ...e, id: '', planId: x.planId }, [x]).length);
    return same.find((x) => x.createdBy !== uid) ?? same[0] ?? null;
  }

  /** Approves an entry on the server, which also puts right a service not held that day. */
  async approve(e: Entry, doubles: string[] = []) {
    await confirmMoney(e.id, e.amount, doubles);
  }

  /**
   * A second Treasurer voids an entry. Online only, and the database
   * checks they signed in within the last 10 minutes.
   */
  async review(id: string, uid: string, status: 'rejected', note = '') {
    await updateDoc(doc(this.db, 'contributions', id), {
      status,
      reviewedBy: uid,
      reviewedAt: serverTimestamp(),
      ...(note.trim() ? { reviewNote: note.trim().slice(0, 300) } : {}),
    });
    // A gift for a project: the project's totals follow.
    const planId = [...this.pending, ...[...this.byYear.values()].flat()].find((e) => e.id === id)?.planId;
    if (planId) void refreshProject(planId, `contributions/${id}`, status);
    void refreshTreasury();
  }

  close() {
    for (const stop of [...this.stops, ...this.years.values()]) stop();
    this.stops = [];
    this.years.clear();
  }
}

function toEntry(id: string, d: Record<string, unknown>): Entry {
  return {
    id,
    kind: d.kind === 'collection' ? 'collection' : 'receipt',
    date: String(d.date ?? ''),
    fund: String(d.fund ?? ''),
    amount: Number(d.amount ?? 0),
    method: String(d.method ?? ''),
    reference: s(d.reference),
    service: s(d.service),
    note: s(d.note),
    personId: s(d.personId),
    giverName: s(d.giverName),
    familyId: s(d.familyId),
    asFamily: d.asFamily === true,
    planId: s(d.planId),
    countedBy: s(d.countedBy),
    verifiedBy: s(d.verifiedBy),
    status: d.status === 'approved' || d.status === 'rejected' ? d.status : 'pending',
    createdBy: String(d.createdBy ?? ''),
    reviewedBy: s(d.reviewedBy),
    reviewNote: s(d.reviewNote),
    reviewedName: s(d.reviewedName),
    reviewedAs: d.reviewedAs === 'elder' || d.reviewedAs === 'witness' ? d.reviewedAs : null,
  };
}
