/**
 * Requests for church money: the Treasurer and Elders see them all; others see their own.
 * Asking works offline (through the outbox); each decision is online, and approving or
 * paying needs a recent sign-in (the rules check it). The Treasury summary (how much is
 * free) and the church's approval rules come with it.
 */
import {
  collection,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { churchDate } from '../../../shared/attendance';
import { DEFAULT_FUNDS, type Fund } from '../../../shared/finance';
import { requestNumber, type ExpenseRequest, type Step } from '../../../shared/expenses';
import { DEFAULT_RULES, rulesFrom, type ApprovalRules, type Route } from '../../../shared/approvals';
import { EMPTY_SUMMARY, summaryFrom, type TreasurySummary } from '../../../shared/treasury';
import { forgetRules, refreshTreasury, routing } from '../treasury';
import { isElder, isTreasurer, type Role } from '../../../shared/roles';
import type { SyncEngine } from '../sync/engine';
import { notifyOthers } from '../push';
import { departmentsFor } from '../rota';
import { refreshProject } from '../projects';
import { totalsFrom, type Totals } from '../../../shared/projects';

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);

const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

export function toRequest(id: string, d: Record<string, unknown>): ExpenseRequest {
  const st = d.status;
  const route: Route = d.route === 'direct' || d.route === 'treasurer' ? d.route : 'elders';
  return {
    id,
    purpose: String(d.purpose ?? ''),
    amount: Number(d.amount ?? 0),
    neededBy: s(d.neededBy),
    department: s(d.department),
    fund: s(d.fund),
    category: s(d.category) ?? 'Other',
    requestedBy: String(d.requestedBy ?? ''),
    requesterName: String(d.requesterName ?? ''),
    date: String(d.date ?? ''),
    status: st === 'approved' || st === 'paid' || st === 'rejected' ? st : 'submitted',
    route,
    need: typeof d.need === 'number' ? d.need : route === 'direct' ? 0 : 1,
    approverIds: list(d.approverIds),
    approverNames: list(d.approverNames),
    declineName: s(d.declineName),
    declineNote: s(d.declineNote),
    declineBy: s(d.declineBy),
    declinedAt:
      st === 'rejected' && d.decidedAt && typeof (d.decidedAt as { toMillis?: unknown }).toMillis === 'function'
        ? (d.decidedAt as { toMillis(): number }).toMillis()
        : null,
    paidBy: s(d.paidBy),
    paidName: s(d.paidName),
    paidDate: s(d.paidDate),
    paidMethod: s(d.paidMethod),
    paidRef: s(d.paidRef),
    planId: s(d.planId),
    budgetLineId: s(d.budgetLineId),
    lineAmount: typeof d.lineAmount === 'number' ? d.lineAmount : null,
  };
}

export interface NewRequest {
  purpose: string;
  amount: number;
  neededBy: string;
  /** On behalf of: a department or a person. */
  department: string;
  fund: string;
  /** The kind of expense (a routine one, or Other). */
  category: string;
  /** Approved at once (a routine or small request, with the money there). */
  straight: boolean;
}

export class ExpensesData {
  requests = $state<ExpenseRequest[]>([]);
  funds = $state<Fund[]>(DEFAULT_FUNDS);
  myName = $state('');
  ready = $state(false);
  /** For requests against a plan's budget: what has been asked per line, and the project's gifts. */
  totals = $state<Record<string, Totals>>({});
  /** The church's approval rules, and the Treasury summary (how much is free). */
  rules = $state<ApprovalRules>(DEFAULT_RULES);
  summary = $state<TreasurySummary>(EMPTY_SUMMARY);
  /** The summary has come (until then its figures are not shown as 0). */
  summaryReady = $state(false);
  /** The church's departments, and those this person serves in (to fill in a request). */
  departments = $state<string[]>([]);
  mine = $state<string[]>([]);
  private stops: Unsubscribe[] = [];
  // Bookkeeping only (never shown), so not reactive.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private watched = new Set<string>();
  private named: Promise<void>;

  constructor(
    private readonly db: Firestore,
    private readonly sync: SyncEngine,
    readonly uid: string,
    readonly roles: readonly Role[],
    personId: string,
    fallbackName: string,
  ) {
    this.myName = fallbackName;
    // The name on the member record, as other people know them.
    this.named = getDoc(doc(db, 'people', personId))
      .then((d) => {
        if (d.get('name')) this.myName = String(d.get('name'));
      })
      .catch(() => {});
    void departmentsFor(personId)
      .then((d) => {
        this.departments = d.all;
        this.mine = d.mine;
      })
      .catch(() => {});
    const all = isTreasurer(roles) || isElder(roles);
    const q = all
      ? collection(db, 'expenseRequests')
      : query(collection(db, 'expenseRequests'), where('requestedBy', '==', uid));
    this.stops.push(
      onSnapshot(
        q,
        (snap) => {
          this.requests = snap.docs
            .map((d) => toRequest(d.id, d.data()))
            .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
          this.ready = true;
          for (const r of this.requests) if (r.planId) this.watchTotals(r.planId);
        },
        () => (this.ready = true),
      ),
      onSnapshot(
        doc(db, 'config', 'approvals'),
        (snap) => {
          this.rules = rulesFrom(snap.data());
          forgetRules();
        },
        () => {},
      ),
      onSnapshot(
        doc(db, 'treasury', 'summary'),
        (snap) => {
          this.summary = summaryFrom(snap.data());
          this.summaryReady = true;
        },
        () => (this.summaryReady = true),
      ),
      onSnapshot(
        doc(db, 'config', 'finance'),
        (snap) => {
          const f = snap.get('funds') as Fund[] | undefined;
          if (Array.isArray(f) && f.length) this.funds = f;
        },
        () => {},
      ),
    );
  }

  async ask(r: NewRequest): Promise<string> {
    // Wait (briefly, in case of no signal) for the member record's name.
    await Promise.race([this.named, new Promise((ok) => setTimeout(ok, 4000))]);
    const date = churchDate(Date.now());
    const id = requestNumber(date);
    await this.sync.submit({
      path: `expenseRequests/${id}`,
      data: {
        purpose: r.purpose.trim().slice(0, 200),
        amount: r.amount,
        neededBy: r.neededBy || null,
        department: r.department.trim() || null,
        fund: r.fund || null,
        requesterName: this.myName.slice(0, 120),
        date,
        ...(await routing(r.amount, r.category, this.roles)),
        status: r.straight ? 'approved' : 'submitted',
      },
      byFields: ['requestedBy'],
      stamp: ['createdAt'],
      label: `Money request ${id}`,
    });
    notifyOthers('expense', id);
    void refreshTreasury();
    return id;
  }

  private watchTotals(planId: string) {
    if (this.watched.has(planId)) return;
    this.watched.add(planId);
    this.stops.push(
      onSnapshot(
        doc(this.db, `plans/${planId}/money/totals`),
        (d) => (this.totals = { ...this.totals, [planId]: totalsFrom(d.data()) }),
        () => {},
      ),
    );
  }

  /** A decline taken back by whoever declined (for ten minutes): it waits again as it did. */
  async undoDecline(id: string) {
    await updateDoc(doc(this.db, 'expenseRequests', id), {
      status: 'submitted',
      declineBy: deleteField(),
      declineName: deleteField(),
      declineNote: deleteField(),
      decidedAt: deleteField(),
    });
    void refreshTreasury();
  }

  /** One decision (online): approve, decline (with the reason), send on, or pay. */
  async act(id: string, step: Step, note: string, pay?: { date: string; method: string; ref: string }) {
    await this.named;
    const r = this.requests.find((x) => x.id === id);
    if (!r) return;
    const name = this.myName.slice(0, 120);
    let change: Record<string, unknown>;
    if (step === 'approve') {
      const ids = [...r.approverIds, this.uid];
      change = {
        approverIds: ids,
        approverNames: [...r.approverNames, name],
        status: ids.length >= r.need ? 'approved' : 'submitted',
        decidedAt: serverTimestamp(),
      };
    } else if (step === 'decline')
      change = {
        status: 'rejected',
        declineBy: this.uid,
        declineName: name,
        declineNote: note.trim().slice(0, 300),
        decidedAt: serverTimestamp(),
      };
    else if (step === 'send') change = { status: 'approved', decidedAt: serverTimestamp() };
    else
      change = {
        status: 'paid',
        paidBy: this.uid,
        paidName: name,
        paidAt: serverTimestamp(),
        paidDate: pay!.date,
        paidMethod: pay!.method,
        ...(pay!.ref.trim() ? { paidRef: pay!.ref.trim().slice(0, 60) } : {}),
      };
    await updateDoc(doc(this.db, 'expenseRequests', id), change);
    notifyOthers('expense', id);
    void refreshTreasury();
    if (r.planId) void refreshProject(r.planId, `expenseRequests/${id}`, String(change.status));
  }

  /** The church's approval rules (the Admin). */
  async saveRules(next: ApprovalRules) {
    await this.sync.submit({
      path: 'config/approvals',
      data: {
        threshold: next.threshold,
        eldersNeeded: Math.round(next.eldersNeeded),
        routine: next.routine.slice(0, 20),
        openingBalance: next.openingBalance,
        openingDate: next.openingDate || null,
      },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: 'Approval rules',
    });
    forgetRules();
    void refreshTreasury();
  }

  close() {
    for (const stop of this.stops) stop();
    this.stops = [];
  }
}
