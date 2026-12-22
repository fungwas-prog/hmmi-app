/**
 * Confirming money received. A second Treasurer does it in Finance; so may an Elder, and
 * whoever the Treasurer named as counting or verifying a collection (they witnessed it).
 * Neither may read the receipts, so this lists what is waiting without the giver, the
 * reference or the note, and records the confirmation. Nobody confirms what they recorded.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { confirmsAs, twinsOf, type ToConfirm } from '../../shared/finance.js';
import { serviceFix } from '../../shared/attendance.js';
import { claimsFrom, sessionExpired } from '../../shared/roles.js';
import { doubleNote, meetingsList, recorder, row, settleDoubles, withService, type Row } from './doubles.js';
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

export const moneyToConfirm = onCall(options, async (req) => {
  const me = caller(req);
  const db = getFirestore();
  // What two Treasurers each entered (perhaps with no signal) needs no one else.
  await catchUp();
  const meetings = await meetingsList();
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
      ).docs.map((d) => withService(row(d), meetings)),
    );
  const entries = mine
    .map((e): ToConfirm => {
      const twins = twinsOf(withService(e, meetings), near);
      return {
        id: e.id,
        kind: e.kind === 'collection' ? 'collection' : 'receipt',
        date: String(e.date ?? ''),
        fund: String(e.fund ?? ''),
        amount: Number(e.amount ?? 0),
        method: String(e.method ?? ''),
        service: e.service ?? null,
        countedBy: e.kind === 'collection' ? (e.countedBy ?? null) : null,
        verifiedBy: e.kind === 'collection' ? (e.verifiedBy ?? null) : null,
        twins,
        confirmed: twins.filter((t) => near.find((x) => x.id === t)?.status === 'approved'),
        serviceFix: serviceFix(meetings, e.service, String(e.date ?? '')),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return { entries };
});

/** Never stops the list from opening: it is tried again the next time. */
export async function catchUp() {
  try {
    const plans = await settleDoubles();
    await Promise.allSettled(plans.map((p) => refresh(p)));
  } catch (e) {
    console.warn('Doubles not settled', e);
  }
}

const ENTRY = /^[RC]\d{4}-[A-Z0-9]{5}$/;

/**
 * Confirms an entry. `doubles` are the same money entered again: they are set aside in the
 * same step, so it is counted once (the entry itself may be confirmed already). A service
 * not held that day is put right.
 */
export const confirmMoney = onCall(options, async (req) => {
  const me = caller(req);
  const id = String(req.data?.id ?? '');
  const given: unknown = req.data?.doubles ?? [];
  if (!ENTRY.test(id)) throw new HttpsError('invalid-argument', 'Which entry?');
  if (!Array.isArray(given) || given.length > 10 || given.some((x) => typeof x !== 'string' || !ENTRY.test(x)))
    throw new HttpsError('invalid-argument', 'Which entries?');
  const doubles = [...new Set(given as string[])].filter((x) => x !== id);
  // As for every approval of money: signed in within the last 10 minutes.
  if (Date.now() / 1000 - me.authTime >= 600)
    throw new HttpsError('failed-precondition', 'Please sign in again to confirm it is you.');
  const db = getFirestore();
  const at = (x: string) => db.doc(`contributions/${x}`);
  const name = String((await db.doc(`people/${me.personId}`).get()).get('name') ?? '');
  const meetings = await meetingsList();
  const plans = await db.runTransaction(async (tx) => {
    const [d, ...others] = await tx.getAll(at(id), ...doubles.map(at));
    if (!d!.exists || others.some((o) => !o.exists)) throw new HttpsError('not-found', 'No such entry.');
    const entry: Row = withService(row(d!), meetings);
    const already = entry.status === 'approved' && doubles.length > 0;
    for (const o of already ? others : [d!, ...others]) {
      if (!confirmsAs(o.data()!, me, await recorder(String(o.get('createdBy')))))
        throw new HttpsError('permission-denied', 'You cannot confirm this entry.');
      if (o.get('status') !== 'pending') throw new HttpsError('failed-precondition', 'It has already been dealt with.');
    }
    // The amount seen is the amount confirmed.
    if (req.data?.amount !== entry.amount) throw new HttpsError('failed-precondition', 'The amount is different.');
    if (others.some((o) => !twinsOf(entry, [withService(row(o), meetings)]).length))
      throw new HttpsError('failed-precondition', 'They are not the same.');
    const review = { reviewedBy: me.uid, reviewedAt: FieldValue.serverTimestamp(), reviewedName: name };
    if (!already) {
      const was = d!.get('service') ?? null;
      const fixed = (entry.service ?? null) !== was;
      const notes = [
        doubles.length ? `Entered twice, counted once (${doubles.join(', ')} set aside)` : '',
        fixed ? `Service put right: it said ${was}` : '',
      ].filter(Boolean);
      tx.update(d!.ref, {
        ...review,
        status: 'approved',
        reviewedAs: confirmsAs(d!.data()!, me, await recorder(String(d!.get('createdBy')))),
        ...(fixed ? { service: entry.service } : {}),
        ...(notes.length ? { reviewNote: notes.join('. ') } : {}),
      });
    }
    for (const o of others)
      tx.update(o.ref, { ...review, status: 'rejected', doubleOf: id, reviewNote: doubleNote(id) });
    return [...new Set([d!, ...others].map((x) => x.get('planId') as string | null).filter((p) => !!p))] as string[];
  });
  // The totals follow; if one fails, the app brings them up to date when Finance is next opened.
  await Promise.allSettled([recomputeTreasury(), ...plans.map((p) => refresh(p))]);
  return { ok: true };
});
