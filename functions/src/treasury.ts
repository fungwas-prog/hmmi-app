/**
 * The Treasury summary (treasury/summary; see shared/treasury.ts): received, promised, paid
 * out, cash in hand, approved and not yet paid, and free to approve. The app calls
 * refreshTreasury after a money action and when Finance or Approvals is opened, so it is
 * right however often it runs, and catches up anything sent from an offline queue. Elders
 * see how much is free without reading the receipts. Phones never write it.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { settleDoubles } from './doubles.js';
import { claimsFrom } from '../../shared/roles.js';
import { rulesFrom } from '../../shared/approvals.js';
import { treasurySummary, type Pledge } from '../../shared/treasury.js';

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export async function recomputeTreasury() {
  const db = getFirestore();
  const [money, reqs, pledges, cfg] = await Promise.all([
    db.collection('contributions').get(),
    db.collection('expenseRequests').get(),
    db.collection('pledges').get(),
    db.doc('config/approvals').get(),
  ]);
  const summary = treasurySummary(
    money.docs.map((d) => ({
      amount: n(d.get('amount')),
      date: String(d.get('date') ?? ''),
      status: String(d.get('status') ?? ''),
      planId: s(d.get('planId')),
      pledgeId: s(d.get('pledgeId')),
    })),
    reqs.docs.map((d) => ({
      amount: n(d.get('amount')),
      status: String(d.get('status') ?? ''),
      paidDate: s(d.get('paidDate')),
      planId: s(d.get('planId')),
    })),
    pledges.docs.map((d): Pledge => ({
      id: d.id,
      giverName: String(d.get('giverName') ?? ''),
      personId: s(d.get('personId')),
      familyId: s(d.get('familyId')),
      fund: String(d.get('fund') ?? ''),
      planId: s(d.get('planId')),
      amount: n(d.get('amount')),
      date: String(d.get('date') ?? ''),
      note: s(d.get('note')),
      status: d.get('status') === 'closed' ? 'closed' : 'open',
    })),
    rulesFrom(cfg.data()),
  );
  await db.doc('treasury/summary').set({ ...summary, at: FieldValue.serverTimestamp() });
  return summary;
}

export const refreshTreasury = onCall({ region: 'africa-south1', maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  if (!claimsFrom(req.auth.token as Record<string, unknown>)) throw new HttpsError('permission-denied', 'No access.');
  // An entry sent late from a phone may be the second count of one already here.
  await settleDoubles().catch((e: unknown) => console.warn('Doubles not settled', e));
  const summary = await recomputeTreasury();
  return { ok: true, summary };
});
