/**
 * Confirming money received. A second Treasurer does it in Finance; so may an Elder, and
 * whoever the Treasurer named as counting or verifying a collection (they witnessed it).
 * Neither may read the receipts, so this lists what is waiting without the giver, the
 * reference or the note, and records the confirmation. Nobody confirms what they recorded.
 */
import { FieldValue, getFirestore, type DocumentData } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { confirmsAs, twinsOf, type ToConfirm } from '../../shared/finance.js';
import { claimsFrom, sessionExpired } from '../../shared/roles.js';
import { refresh } from './projects.js';
import { recomputeTreasury } from './treasury.js';

const options = { region: 'africa-south1', maxInstances: 5 };

function caller(req: CallableRequest) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const claims = claimsFrom(req.auth.token as Record<string, unknown>);
  if (!claims) throw new HttpsError('permission-denied', 'No access.');
  if (sessionExpired(claims.roles, req.auth.token.auth_time, Date.now()))
    throw new HttpsError('unauthenticated', 'Your session has expired. Please sign in again.');
  return { uid: req.auth.uid, authTime: req.auth.token.auth_time, ...claims };
}

/** The person behind the account that recorded an entry (one person may have two accounts). */
async function recorder(uid: string) {
  const u = await getFirestore().doc(`users/${uid}`).get();
  return String(u.get('personId') ?? '');
}

type Row = { id: string; kind?: unknown; [field: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const row = (d: { id: string; data(): DocumentData }): Row => ({ ...d.data(), id: d.id });

export const moneyToConfirm = onCall(options, async (req) => {
  const me = caller(req);
  const db = getFirestore();
  const waiting = (await db.collection('contributions').where('status', '==', 'pending').get()).docs.map(row);
  const recorders = new Map<string, string>();
  for (const u of new Set(waiting.map((e) => String(e.createdBy)))) recorders.set(u, await recorder(u));
  const mine = waiting.filter((e) => confirmsAs(e, me, recorders.get(String(e.createdBy)) ?? ''));
  const dates = [...new Set(mine.map((e) => String(e.date)))];
  const near: Row[] = [];
  for (let i = 0; i < dates.length; i += 30)
    near.push(
      ...(
        await db
          .collection('contributions')
          .where('date', 'in', dates.slice(i, i + 30))
          .get()
      ).docs.map(row),
    );
  const entries = mine
    .map((e): ToConfirm => ({
      id: e.id,
      kind: e.kind === 'collection' ? 'collection' : 'receipt',
      date: String(e.date ?? ''),
      fund: String(e.fund ?? ''),
      amount: Number(e.amount ?? 0),
      method: String(e.method ?? ''),
      service: e.service ?? null,
      countedBy: e.kind === 'collection' ? (e.countedBy ?? null) : null,
      verifiedBy: e.kind === 'collection' ? (e.verifiedBy ?? null) : null,
      twins: twinsOf(e, near),
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return { entries };
});

export const confirmMoney = onCall(options, async (req) => {
  const me = caller(req);
  const id = String(req.data?.id ?? '');
  if (!/^[RC]\d{4}-[A-Z0-9]{5}$/.test(id)) throw new HttpsError('invalid-argument', 'Which entry?');
  // As for every approval of money: signed in within the last 10 minutes.
  if (Date.now() / 1000 - me.authTime >= 600)
    throw new HttpsError('failed-precondition', 'Please sign in again to confirm it is you.');
  const db = getFirestore();
  const ref = db.doc(`contributions/${id}`);
  const name = String((await db.doc(`people/${me.personId}`).get()).get('name') ?? '');
  const planId = await db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    if (!d.exists) throw new HttpsError('not-found', 'No such entry.');
    const as = confirmsAs(d.data()!, me, await recorder(String(d.get('createdBy'))));
    if (!as) throw new HttpsError('permission-denied', 'You cannot confirm this entry.');
    if (d.get('status') !== 'pending') throw new HttpsError('failed-precondition', 'It has already been dealt with.');
    // The amount seen is the amount confirmed.
    if (req.data?.amount !== d.get('amount')) throw new HttpsError('failed-precondition', 'The amount is different.');
    tx.update(ref, {
      status: 'approved',
      reviewedBy: me.uid,
      reviewedAt: FieldValue.serverTimestamp(),
      reviewedName: name,
      reviewedAs: as,
    });
    return (d.get('planId') as string | null | undefined) ?? null;
  });
  // The totals follow; if one fails, the app brings them up to date when Finance is next opened.
  await Promise.allSettled([recomputeTreasury(), ...(planId ? [refresh(planId)] : [])]);
  return { ok: true };
});
