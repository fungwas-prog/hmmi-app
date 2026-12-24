/**
 * The morning reminder: one notification each, to those with something waiting: approvals,
 * money to confirm, care requests and visits, and their planner cards. The same lines as
 * Home's "Waiting for you". Only phones with notifications on, once a day each.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { addDays, churchDate } from '../../shared/attendance.js';
import { Tree, cardFrom, jobsOf, type MyJob } from '../../shared/cards.js';
import type { CareRequest } from '../../shared/care.js';
import type { ExpenseRequest } from '../../shared/expenses.js';
import { confirmsAs } from '../../shared/finance.js';
import { isActivePlan, type PlanDoc, type PlanTask } from '../../shared/planner.js';
import { claimsFrom, isAdmin, isCare, isElder, type Role } from '../../shared/roles.js';
import {
  careLines,
  expenseLines,
  moneyLines,
  morningNotice,
  plannerLines,
  visitLines,
  type PlannedVisit,
} from '../../shared/waiting.js';
import { catchUp } from './confirm.js';
import { send } from './push.js';

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Each person's own cards on the events and projects now running. */
async function plannerJobs(names: Map<string, string>, people: { personId: string; roles: Role[] }[], today: string) {
  const db = getFirestore();
  const out = new Map<string, MyJob[]>();
  const plans = (await db.collection('plans').get()).docs
    .map((d) => ({ ...(d.data() as PlanDoc), id: d.id }))
    .filter((p) => p.status !== 'cancelled' && isActivePlan({ ...p, date: p.date ?? '' }, today));
  // (Every plan's cards asked for at once.)
  const read = await Promise.all(plans.map((p) => db.collection(`plans/${p.id}/tasks`).get()));
  for (const [i, p] of plans.entries()) {
    const tasks = read[i]!.docs.map(
      (d) =>
        ({
          due: null,
          done: false,
          ...d.data(),
          id: d.id,
          whoIds: list(d.get('whoIds')),
          whoOthers: list(d.get('whoOthers')),
        }) as unknown as PlanTask & Record<string, unknown>,
    );
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const inProgramme = (t: PlanTask) => {
      for (let x = byId.get(t.parentId ?? ''); x; x = byId.get(x.parentId ?? ''))
        if (x.role === 'programme') return true;
      return false;
    };
    const cards = tasks.map((t) => cardFrom(t, inProgramme(t), (id) => names.get(id) ?? ''));
    for (const { personId: who, roles } of people) {
      // Those who cannot open it are not told of it.
      if (!(who in (p.members ?? {})) && !isElder(roles)) continue;
      const jobs = jobsOf(new Tree(cards), { title: p.title, kind: p.kind, date: p.date ?? '' }, who, today);
      out.set(who, [...(out.get(who) ?? []), ...jobs]);
    }
  }
  return out;
}

/** Sends this morning's reminders. How many people were told, of those with something waiting. */
export async function morning(now = Date.now()): Promise<{ told: number; waiting: number }> {
  const db = getFirestore();
  const today = churchDate(now);
  const phones = new Map<string, string[]>();
  for (const t of (await db.collection('pushTokens').get()).docs)
    phones.set(String(t.get('uid')), [...(phones.get(String(t.get('uid'))) ?? []), t.id]);
  if (!phones.size) return { told: 0, waiting: 0 };

  await catchUp();
  const [users, people, money, expenses, care, visits] = await Promise.all([
    db.collection('users').get(),
    db.collection('people').get(),
    db.collection('contributions').where('status', '==', 'pending').get(),
    db.collection('expenseRequests').where('status', 'in', ['submitted', 'approved']).get(),
    db.collection('careRequests').where('status', '==', 'open').get(),
    db.collection('careVisits').where('date', '>=', addDays(today, -60)).get(),
  ]);
  const personOf = new Map(users.docs.map((u) => [u.id, String(u.get('personId') ?? '')]));
  const names = new Map(people.docs.map((p) => [p.id, String(p.get('name') ?? '')]));
  const accounts = users.docs
    .map((u) => ({ uid: u.id, personId: String(u.get('personId') ?? ''), roles: list(u.get('roles')) as Role[] }))
    .filter((a) => a.personId && a.roles.length && phones.has(a.uid));
  const jobs = await plannerJobs(names, accounts, today);

  const asks = expenses.docs.map((d) => ({ approverIds: [], ...d.data(), id: d.id }) as unknown as ExpenseRequest);
  const requests = care.docs.map((d) => ({ ...d.data(), id: d.id }) as unknown as CareRequest);
  const planned = visits.docs.map(
    (d) => ({ time: null, followUp: null, who: '', ...d.data(), id: d.id }) as unknown as PlannedVisit,
  );
  let told = 0;
  let waiting = 0;
  for (const a of accounts) {
    const toConfirm = money.docs.filter((e) => confirmsAs(e.data(), a, personOf.get(String(e.get('createdBy'))) ?? ''));
    const notice = morningNotice([
      ...(isCare(a.roles) ? visitLines(planned, today, addDays(today, 1), names.get(a.personId) ?? '') : []),
      ...plannerLines(jobs.get(a.personId) ?? [], today),
      ...moneyLines(toConfirm.length),
      ...expenseLines(asks, a.uid, a.roles),
      // Confidential prayer requests are the Elders' only.
      ...careLines(
        requests.filter((r) => isElder(a.roles) || !r.private),
        a.uid,
        a.roles,
      ),
    ]);
    if (!notice) continue;
    waiting++;
    const marker = db.doc(`pushLog/morning_${today}_${a.uid}`);
    const to = phones.get(a.uid)!;
    // The day's mark is made before sending, and only one maker can make it: should the timer
    // fire twice, or an Admin send by hand at the same moment, nobody is told twice.
    const mine = await marker.create({ at: FieldValue.serverTimestamp(), to, body: notice.body }).then(
      () => true,
      () => false,
    );
    if (!mine) continue;
    const sent = await send(to, notice).catch((e) => {
      console.warn('Morning reminder not sent', a.uid, e);
      return 0;
    });
    await marker.set({ sent }, { merge: true });
    if (sent) told++;
  }
  return { told, waiting };
}

/** An Admin sends this morning's reminders now (nobody is told twice in a day). */
export const morningNow = onCall({ region: 'africa-south1', maxInstances: 1 }, async (req) => {
  const claims = req.auth && claimsFrom(req.auth.token as Record<string, unknown>);
  if (!claims || !isAdmin(claims.roles)) throw new HttpsError('permission-denied', 'For Admins.');
  return morning();
});

/**
 * The daily timer: a Cloud Scheduler job in each project ("morning-reminder", 07:00
 * Africa/Lusaka) calls this. Google refuses every other caller. Cloud Scheduler is not in
 * africa-south1, so the job lives in europe-west1 (it holds no church data); see
 * docs/morning-reminder.md.
 */
const TIMER: Record<string, string> = {
  'hmmi-activity-book-test': '525275561857-compute@developer.gserviceaccount.com',
  'hmmi-activity-book': '461134134909-compute@developer.gserviceaccount.com',
};
export const morningTimer = onRequest(
  {
    region: 'africa-south1',
    maxInstances: 1,
    timeoutSeconds: 120,
    invoker: TIMER[process.env.GCLOUD_PROJECT ?? ''] ?? 'private',
  },
  async (req, res) => {
    if (req.method !== 'POST') return void res.status(405).end();
    const r = await morning();
    console.log('Morning reminder', r);
    res.json(r);
  },
);
