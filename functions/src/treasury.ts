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
import { pledgeReceived, treasurySummary, type Pledge } from '../../shared/treasury.js';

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
  await ownPledges(
    pledges.docs.map((d) => ({
      id: d.id,
      personId: s(d.get('personId')),
      fund: String(d.get('fund') ?? ''),
      amount: n(d.get('amount')),
      date: String(d.get('date') ?? ''),
      open: d.get('status') !== 'closed',
    })),
    pledgeReceived(
      money.docs.map((d) => ({
        amount: n(d.get('amount')),
        date: String(d.get('date') ?? ''),
        status: String(d.get('status') ?? ''),
        planId: s(d.get('planId')),
        pledgeId: s(d.get('pledgeId')),
      })),
    ),
  ).catch((e: unknown) => console.warn('Own pledges not written', e));
  return summary;
}

/**
 * Each person's own open pledges and what has come in against them (myPledges/<personId>):
 * shown to that person alone, on their Home. Nobody else can read it, and it names no one.
 */
async function ownPledges(
  pledges: { id: string; personId: string | null; fund: string; amount: number; date: string; open: boolean }[],
  received: Record<string, number>,
) {
  const db = getFirestore();
  const by = new Map<string, { fund: string; amount: number; given: number; date: string }[]>();
  for (const p of pledges) {
    if (!p.personId || !p.open) continue;
    by.set(p.personId, [
      ...(by.get(p.personId) ?? []),
      { fund: p.fund, amount: p.amount, given: received[p.id] ?? 0, date: p.date },
    ]);
  }
  const had = await db.collection('myPledges').get();
  // (Compared field by field in a set order: what is read back does not keep the order written.)
  type Line = { fund: string; amount: number; given: number; date: string };
  const same = (list: Line[]) => JSON.stringify(list.map((l) => [l.fund, l.amount, l.given, l.date]));
  const stored = new Map(
    had.docs.map((d) => {
      const list = d.get('pledges');
      return [d.id, Array.isArray(list) ? same(list as Line[]) : ''];
    }),
  );
  // Only what has changed is written, a few hundred at a time (a batch holds 500 at most).
  const writes: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  for (const d of had.docs) if (!by.has(d.id)) writes.push((b) => b.delete(d.ref));
  for (const [personId, list] of by) {
    const pledges = list.slice(0, 10);
    if (stored.get(personId) === same(pledges)) continue;
    writes.push((b) => b.set(db.doc(`myPledges/${personId}`), { pledges, at: FieldValue.serverTimestamp() }));
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + 400)) w(batch);
    await batch.commit();
  }
}

export const refreshTreasury = onCall({ region: 'africa-south1', maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  if (!claimsFrom(req.auth.token as Record<string, unknown>)) throw new HttpsError('permission-denied', 'No access.');
  // An entry sent late from a phone may be the second count of one already here.
  await settleDoubles().catch((e: unknown) => console.warn('Doubles not settled', e));
  const summary = await recomputeTreasury();
  return { ok: true, summary };
});
