/**
 * One amount entered by two people. Two Treasurers who each record the same collection or
 * gift (often with no signal, so neither could see the other's entry) have both vouched for
 * it: the later entry counts as the approval of the first, and is itself set aside as a
 * double. Entries by the same person, or that differ in any way, are left for someone to decide.
 */
import { FieldValue, getFirestore, type DocumentData } from 'firebase-admin/firestore';
import { DEFAULT_MEETINGS, serviceFix, type Meeting } from '../../shared/attendance.js';
import { isSecondCount, twinsOf } from '../../shared/finance.js';

export type Row = { id: string; kind?: unknown; [field: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
export const row = (d: { id: string; data(): DocumentData | undefined }): Row => ({ ...d.data(), id: d.id });

export async function meetingsList(): Promise<Meeting[]> {
  const m = (await getFirestore().doc('config/meetings').get()).get('meetings') as Meeting[] | undefined;
  return Array.isArray(m) && m.length ? m : DEFAULT_MEETINGS;
}
/** An entry with its service put right (Midweek Service on a Saturday is the Sabbath Service). */
export const withService = (e: Row, meetings: Meeting[]): Row => {
  const fix = serviceFix(meetings, e.service as string | null, String(e.date ?? ''));
  return fix ? { ...e, service: fix } : e;
};

/** The person behind the account that recorded an entry (one person may have two accounts). */
export async function recorder(uid: string) {
  const u = await getFirestore().doc(`users/${uid}`).get();
  return String(u.get('personId') ?? '');
}

export const doubleNote = (first: string) => `Entered twice: the same as ${first}`;

/** Pairs up what two people entered. Returns the projects whose totals changed. */
export async function settleDoubles(): Promise<string[]> {
  const db = getFirestore();
  const snap = await db.collection('contributions').where('status', '==', 'pending').get();
  if (snap.size < 2) return [];
  const meetings = await meetingsList();
  const time = (e: Row) => (e.tapAt?.toMillis?.() as number | undefined) ?? 0;
  const rows = snap.docs
    .map((d) => withService(row(d), meetings))
    .sort((a, b) => time(a) - time(b) || a.id.localeCompare(b.id));
  const plans = new Set<string>();
  const done = new Set<string>();
  for (const [i, a] of rows.entries()) {
    if (done.has(a.id)) continue;
    const b = rows.slice(i + 1).find((x) => !done.has(x.id) && twinsOf(a, [x]).length && isSecondCount(a, x));
    if (!b) continue;
    const [pa, pb] = await Promise.all([recorder(String(a.createdBy)), recorder(String(b.createdBy))]);
    if (!pa || !pb || pa === pb) continue;
    const name = String((await db.doc(`people/${pb}`).get()).get('name') ?? '');
    const [ra, rb] = [db.doc(`contributions/${a.id}`), db.doc(`contributions/${b.id}`)];
    const ok = await db.runTransaction(async (tx) => {
      const [da, dc] = await tx.getAll(ra, rb);
      if (da!.get('status') !== 'pending' || dc!.get('status') !== 'pending') return false;
      const review = { reviewedBy: b.createdBy, reviewedAt: FieldValue.serverTimestamp(), reviewedName: name };
      tx.update(ra, {
        ...review,
        status: 'approved',
        reviewedAs: 'treasurer',
        service: a.service ?? null,
        reviewNote: `Also entered by ${name || 'another Treasurer'} as ${b.id}, which counts as the approval`,
      });
      tx.update(rb, { ...review, status: 'rejected', doubleOf: a.id, reviewNote: doubleNote(a.id) });
      return true;
    });
    if (!ok) continue;
    done.add(a.id).add(b.id);
    if (a.planId) plans.add(String(a.planId));
  }
  return [...plans];
}
