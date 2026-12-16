/**
 * Treasury-funded projects (see shared/projects.ts). After a money action the app calls
 * refreshProject; this works out the project's allocations (receipts and collections,
 * without the giver or the note) and totals afresh from the finance records, so they
 * are right however often it runs. The app also calls it when a project is opened,
 * so anything sent from an offline queue is caught up. Phones never write these.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { claimsFrom } from '../../shared/roles.js';
import { allocationFor, fundingTotals, spendingTotals } from '../../shared/projects.js';

const ID = /^[\w-]{1,64}$/;
const WAIT = /^(contributions|expenseRequests)\/[\w-]{1,64}$/;

export async function refresh(planId: string) {
  const db = getFirestore();
  const plan = await db.doc(`plans/${planId}`).get();
  if (!plan.exists) return null;
  const project = plan.get('kind') === 'project';
  const [gifts, reqs, held] = await Promise.all([
    db.collection('contributions').where('planId', '==', planId).get(),
    db.collection('expenseRequests').where('planId', '==', planId).get(),
    db.collection(`plans/${planId}/allocations`).get(),
  ]);
  const batch = db.batch();
  const keep = new Set(gifts.docs.map((d) => d.id));
  for (const d of held.docs) if (!keep.has(d.id)) batch.delete(d.ref);
  for (const g of gifts.docs) batch.set(db.doc(`plans/${planId}/allocations/${g.id}`), allocationFor(g.data()));
  const totals = {
    project,
    ...fundingTotals(gifts.docs.map((d) => d.data())),
    ...spendingTotals(reqs.docs.map((d) => d.data())),
  };
  batch.set(db.doc(`plans/${planId}/money/totals`), { ...totals, at: FieldValue.serverTimestamp() });
  await batch.commit();
  return totals;
}

export const refreshProject = onCall({ region: 'africa-south1', maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  if (!claimsFrom(req.auth.token as Record<string, unknown>)) throw new HttpsError('permission-denied', 'No access.');
  const planId = String(req.data?.planId ?? '');
  if (!ID.test(planId)) throw new HttpsError('invalid-argument', 'Which plan?');
  // The record that was just written, if the app wants it counted: from an offline
  // queue it may not have arrived yet, and the app asks again.
  const wait = typeof req.data?.wait === 'string' ? req.data.wait : '';
  if (wait) {
    if (!WAIT.test(wait)) throw new HttpsError('invalid-argument', 'Wait for what?');
    const w = await getFirestore().doc(wait).get();
    const status = typeof req.data?.status === 'string' ? req.data.status : null;
    if (!w.exists || w.get('planId') !== planId || (status && w.get('status') !== status)) return { retry: true };
  }
  const totals = await refresh(planId);
  return { ok: !!totals };
});
