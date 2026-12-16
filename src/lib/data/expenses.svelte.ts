/**
 * Expense requests: the Treasurer and Elders see them all; other leaders see their own.
 * Asking works offline (through the outbox); each review step is online, and approving
 * or paying needs a recent sign-in (the rules check it).
 */
import {
  collection,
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
import { isElder, isTreasurer, type Role } from '../../../shared/roles';
import type { SyncEngine } from '../sync/engine';
import { notifyOthers } from '../push';
import { refreshProject } from '../projects';
import { totalsFrom, type Totals } from '../../../shared/projects';

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);

export function toRequest(id: string, d: Record<string, unknown>): ExpenseRequest {
  const st = d.status;
  return {
    id,
    purpose: String(d.purpose ?? ''),
    amount: Number(d.amount ?? 0),
    neededBy: s(d.neededBy),
    department: s(d.department),
    fund: s(d.fund),
    requestedBy: String(d.requestedBy ?? ''),
    requesterName: String(d.requesterName ?? ''),
    date: String(d.date ?? ''),
    status: st === 'reviewed' || st === 'approved' || st === 'paid' || st === 'rejected' ? st : 'submitted',
    treasurerBy: s(d.treasurerBy),
    treasurerName: s(d.treasurerName),
    treasurerNote: s(d.treasurerNote),
    elderBy: s(d.elderBy),
    elderName: s(d.elderName),
    elderNote: s(d.elderNote),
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
  department: string;
  fund: string;
}

export class ExpensesData {
  requests = $state<ExpenseRequest[]>([]);
  funds = $state<Fund[]>(DEFAULT_FUNDS);
  myName = $state('');
  ready = $state(false);
  /** For requests against a plan's budget: what has been asked per line, and the project's gifts. */
  totals = $state<Record<string, Totals>>({});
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
        status: 'submitted',
      },
      byFields: ['requestedBy'],
      stamp: ['createdAt'],
      label: `Expense request ${id}`,
    });
    notifyOthers('expense', id);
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

  /** One review step (online). */
  async act(id: string, step: Step, note: string, pay?: { date: string; method: string; ref: string }) {
    await this.named;
    const n = note.trim().slice(0, 300);
    const name = this.myName.slice(0, 120);
    let change: Record<string, unknown>;
    if (step === 'recommend' || step === 'reject-treasurer')
      change = {
        status: step === 'recommend' ? 'reviewed' : 'rejected',
        treasurerBy: this.uid,
        treasurerName: name,
        treasurerAt: serverTimestamp(),
        ...(n ? { treasurerNote: n } : {}),
      };
    else if (step === 'approve' || step === 'reject-elder')
      change = {
        status: step === 'approve' ? 'approved' : 'rejected',
        elderBy: this.uid,
        elderName: name,
        elderAt: serverTimestamp(),
        ...(n ? { elderNote: n } : {}),
      };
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
    const planId = this.requests.find((r) => r.id === id)?.planId;
    if (planId) void refreshProject(planId, `expenseRequests/${id}`, String(change.status));
  }

  close() {
    for (const stop of this.stops) stop();
    this.stops = [];
  }
}
