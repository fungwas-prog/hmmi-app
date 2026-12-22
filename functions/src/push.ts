/**
 * Push notifications. Each phone that turns them on keeps a token in pushTokens
 * (with its account's roles). After an action, the app calls notify with what it
 * did; this reads the record itself, works out who should hear, and sends each
 * notice once (pushLog). Nobody is told of their own action.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { catchUp } from './confirm.js';
import { claimsFrom } from '../../shared/roles.js';
import { pushPlan, type PushKind } from '../../shared/push.js';

/** Sends one notice to these phones; those that no longer take them are forgotten. How many were told. */
export async function send(to: string[], p: { title: string; body: string; tab: string }): Promise<number> {
  if (process.env.FUNCTIONS_EMULATOR === 'true') return to.length;
  const tokens = getFirestore().collection('pushTokens');
  let sent = 0;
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
    await Promise.all(
      res.responses.map((r, j) =>
        !r.success && /not-registered|invalid-registration|invalid-argument/.test(r.error?.code ?? '')
          ? tokens.doc(batch[j]!).delete()
          : null,
      ),
    );
  }
  return sent;
}

export const notify = onCall({ region: 'africa-south1', maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  if (!claimsFrom(req.auth.token as Record<string, unknown>)) throw new HttpsError('permission-denied', 'No access.');
  const kind = req.data?.kind as PushKind;
  const id = String(req.data?.id ?? '');
  const col = {
    announcement: 'announcements',
    expense: 'expenseRequests',
    care: 'careRequests',
    money: 'contributions',
  }[kind];
  if (!col || !/^[\w-]{1,80}$/.test(id)) throw new HttpsError('invalid-argument', 'Nothing to notify.');

  const db = getFirestore();
  // The same money entered by two people settles itself: then nobody needs telling.
  if (kind === 'money') await catchUp();
  const snap = await db.doc(`${col}/${id}`).get();
  // Not arrived yet (sent from an offline queue): the app tries again.
  if (!snap.exists) return { retry: true };
  const record = snap.data()!;
  if (kind === 'money') {
    // Whoever counted or verified it may confirm it too.
    const seen = [record.countedById, record.verifiedById].filter((x): x is string => typeof x === 'string' && !!x);
    const users = seen.length ? await db.collection('users').where('personId', 'in', seen).get() : null;
    record.witnessUids = users?.docs.map((u) => u.id) ?? [];
  }
  const plan = pushPlan(kind, id, record);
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

    sent += await send(to, p);
    // No messaging service in the emulators: record who would have been told.
    if (process.env.FUNCTIONS_EMULATOR === 'true') await marker.set({ to }, { merge: true });
  }
  return { sent };
});
