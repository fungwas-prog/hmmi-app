/**
 * A plan's summary from its task tree (% done, estimated / approved / spent, overdue and
 * waiting-approval counts, health), kept on plans/{planId} so the Planner list and Home's
 * Waiting card need not read every plan's tasks. Phones never write it: when a plan's
 * tasks no longer match its summary, the app that has it open calls refreshPlanSummary
 * (a callable, like refreshProject, so no database trigger and no extra permissions).
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { claimsFrom } from '../../shared/roles.js';
import { churchDate } from '../../shared/attendance.js';
import { planSummaryFrom, type LineStatus, type PlanTask } from '../../shared/planner.js';

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

export async function recomputePlanSummary(planId: string) {
  const db = getFirestore();
  const planRef = db.doc(`plans/${planId}`);
  const planSnap = await planRef.get();
  if (!planSnap.exists) return null;

  const snap = await db.collection(`plans/${planId}/tasks`).get();
  const tasks: PlanTask[] = snap.docs.map((d) => ({
    id: d.id,
    title: String(d.get('title') ?? ''),
    whoIds: list(d.get('whoIds')),
    whoOthers: list(d.get('whoOthers')),
    due: s(d.get('due')),
    done: d.get('done') === true,
    parentId: s(d.get('parentId')),
    order: Number(d.get('order') ?? 0),
    role: d.get('role') === 'programme' ? 'programme' : null,
    budget: typeof d.get('budget') === 'number' ? (d.get('budget') as number) : null,
    time: s(d.get('time')),
    confirmed: d.get('confirmed') === true,
    notes: s(d.get('notes')),
    doneTime: s(d.get('doneTime')),
    quote: s(d.get('quote')),
    status: (d.get('status') as LineStatus | undefined) ?? null,
    decidedBy: s(d.get('decidedBy')),
    spent: typeof d.get('spent') === 'number' ? (d.get('spent') as number) : null,
    requestId: s(d.get('requestId')),
    hired: d.get('hired') === true,
    transport: d.get('transport') === true,
  }));

  const eventDate = s(planSnap.get('date'));
  const summary = planSummaryFrom(tasks, { today: churchDate(Date.now()), eventDate });
  await planRef.set({ summary, summaryAt: FieldValue.serverTimestamp() }, { merge: true });
  return summary;
}

const ID = /^[\w-]{1,64}$/;

export const refreshPlanSummary = onCall({ region: 'africa-south1', maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  if (!claimsFrom(req.auth.token as Record<string, unknown>)) throw new HttpsError('permission-denied', 'No access.');
  const planId = String(req.data?.planId ?? '');
  if (!ID.test(planId)) throw new HttpsError('invalid-argument', 'Which plan?');
  const summary = await recomputePlanSummary(planId);
  return { ok: !!summary, summary };
});
