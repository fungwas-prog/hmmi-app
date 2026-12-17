/**
 * Push notifications. Each phone that turns them on keeps a token in pushTokens
 * (with its account's roles). After an action, the app calls notify with what it
 * did; this reads the record itself, works out who should hear, and sends each
 * notice once (pushLog). Nobody is told of their own action.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { claimsFrom, isElder } from '../../shared/roles.js';
import { reminderText, remindersFor } from '../../shared/planner.js';
import { pushPlan, type PushKind } from '../../shared/push.js';

export const notify = onCall({ region: 'africa-south1', maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  if (!claimsFrom(req.auth.token as Record<string, unknown>)) throw new HttpsError('permission-denied', 'No access.');
  const kind = req.data?.kind as PushKind;
  const id = String(req.data?.id ?? '');
  const col = { announcement: 'announcements', expense: 'expenseRequests', care: 'careRequests' }[kind];
  if (!col || !/^[\w-]{1,80}$/.test(id)) throw new HttpsError('invalid-argument', 'Nothing to notify.');

  const db = getFirestore();
  const snap = await db.doc(`${col}/${id}`).get();
  // Not arrived yet (sent from an offline queue): the app tries again.
  if (!snap.exists) return { retry: true };
  const plan = pushPlan(kind, id, snap.data()!);
  if (!plan.length) return { sent: 0 };

  let sent = 0;
  for (const p of plan) {
    // Once per record and step, however many times the app asks.
    const marker = db.doc(`pushLog/${kind}_${id}_${p.step}`);
    const first = await db.runTransaction(async (tx) => {
      if ((await tx.get(marker)).exists) return false;
      tx.set(marker, { at: FieldValue.serverTimestamp(), by: req.auth!.uid });
      return true;
    });
    if (!first) continue;

    const docs = new Map<string, { uid: string }>();
    const tokens = db.collection('pushTokens');
    if (p.uids.length)
      for (const d of (await tokens.where('uid', 'in', p.uids.slice(0, 30)).get()).docs)
        docs.set(d.id, d.data() as { uid: string });
    if (p.roles.length)
      for (const d of (await tokens.where('roles', 'array-contains-any', p.roles.slice(0, 10)).get()).docs)
        docs.set(d.id, d.data() as { uid: string });
    if (p.everyone) for (const d of (await tokens.get()).docs) docs.set(d.id, d.data() as { uid: string });
    const to = [...docs].filter(([, t]) => !p.except.includes(t.uid)).map(([token]) => token);
    if (!to.length) continue;

    if (process.env.FUNCTIONS_EMULATOR === 'true') {
      // No messaging service in the emulators: record who would have been told.
      await marker.set({ to }, { merge: true });
      sent += to.length;
      continue;
    }
    for (let i = 0; i < to.length; i += 500) {
      const batch = to.slice(i, i + 500);
      const res = await getMessaging().sendEachForMulticast({
        tokens: batch,
        notification: { title: p.title, body: p.body },
        data: { tab: p.tab },
        webpush: { fcmOptions: { link: `/?tab=${p.tab}` }, notification: { icon: '/icons/icon-192.png' } },
        android: { notification: { color: '#1A56A8' } },
      });
      sent += res.successCount;
      // Forget phones that no longer take notifications.
      await Promise.all(
        res.responses.map((r, j) =>
          !r.success && /not-registered|invalid-registration|invalid-argument/.test(r.error?.code ?? '')
            ? tokens.doc(batch[j]!).delete()
            : null,
        ),
      );
    }
  }
  return { sent };
});

/**
 * Reminds everyone on a plan's roll of what is theirs: unfinished tasks, parts in the
 * programme, approved items to buy. Leaders only; at most once an hour per plan.
 */
export const remindPlan = onCall({ region: 'africa-south1', maxInstances: 3 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const claims = claimsFrom(req.auth.token as Record<string, unknown>);
  if (!claims) throw new HttpsError('permission-denied', 'No access.');
  const planId = String(req.data?.planId ?? '');
  if (!/^[\w-]{1,40}$/.test(planId)) throw new HttpsError('invalid-argument', 'No plan.');
  const db = getFirestore();
  const plan = await db.doc(`plans/${planId}`).get();
  if (!plan.exists) throw new HttpsError('not-found', 'No such plan.');
  // Elders, or the plan's lead (or whoever keeps its team).
  const rights = ((plan.get('members') ?? {})[claims.personId]?.rights ?? []) as string[];
  if (!isElder(claims.roles) && !rights.includes('lead') && !rights.includes('team'))
    throw new HttpsError('permission-denied', 'For the Project lead and the Elders.');

  const hour = new Date().toISOString().slice(0, 13);
  const marker = db.doc(`pushLog/plan_${planId}_${hour}`);
  if ((await marker.get()).exists)
    throw new HttpsError('resource-exhausted', 'Reminders were sent less than an hour ago.');

  const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
  const [tasks, programme, budget] = await Promise.all(
    ['tasks', 'programme', 'budget'].map((c) => db.collection(`plans/${planId}/${c}`).get()),
  );
  const reminders = remindersFor(
    tasks!.docs.map((d) => ({
      id: d.id,
      title: String(d.get('title') ?? ''),
      due: d.get('due') ?? null,
      done: d.get('done') === true,
      whoIds: list(d.get('whoIds')),
      whoOthers: [],
      status: d.get('status') ?? null,
      budget: typeof d.get('budget') === 'number' ? (d.get('budget') as number) : null,
    })),
    programme!.docs.map((d) => ({
      id: d.id,
      order: Number(d.get('order') ?? 0),
      time: d.get('time') ?? null,
      item: String(d.get('item') ?? ''),
      notes: null,
      whoIds: list(d.get('whoIds')),
      whoOthers: [],
    })),
    budget!.docs.map((d) => ({
      id: d.id,
      item: String(d.get('item') ?? ''),
      amount: Number(d.get('amount') ?? 0),
      status: d.get('status') ?? 'proposed',
      decidedBy: null,
      spent: null,
      requestId: null,
      whoIds: list(d.get('whoIds')),
      whoOthers: [],
    })),
  );
  const info = { title: String(plan.get('title') ?? ''), date: String(plan.get('date') ?? '') };

  // Each person's account (by their person id), then their phones.
  const personIds = reminders.map((r) => r.personId);
  const uidOf = new Map<string, string>();
  for (let i = 0; i < personIds.length; i += 30)
    for (const u of (
      await db
        .collection('users')
        .where('personId', 'in', personIds.slice(i, i + 30))
        .get()
    ).docs)
      uidOf.set(String(u.get('personId')), u.id);
  const names = new Map<string, string>();
  await Promise.all(
    personIds.map(async (id) => names.set(id, String((await db.doc(`people/${id}`).get()).get('name') ?? ''))),
  );

  let phones = 0;
  const sentTo: string[] = [];
  for (const r of reminders) {
    const uid = uidOf.get(r.personId);
    if (!uid) continue;
    const tokens = (await db.collection('pushTokens').where('uid', '==', uid).get()).docs.map((d) => d.id);
    if (!tokens.length) continue;
    const body = reminderText(r, info, names.get(r.personId)?.split(' ')[0] || 'friend')
      .split('\n')
      .slice(1, -1)
      .join('\n');
    if (process.env.FUNCTIONS_EMULATOR === 'true') {
      phones += tokens.length;
      sentTo.push(...tokens);
      continue;
    }
    const res = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title: `🔔 ${info.title}`, body },
      data: { tab: 'planner' },
      webpush: { fcmOptions: { link: '/?tab=planner' }, notification: { icon: '/icons/icon-192.png' } },
    });
    phones += res.successCount;
  }
  await marker.set({
    at: FieldValue.serverTimestamp(),
    by: req.auth.uid,
    people: reminders.length,
    phones,
    to: sentTo,
  });
  return { people: reminders.length, phones };
});
