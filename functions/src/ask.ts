/**
 * "Will you be there?": tells people on an event's cards who have the app. Asked by an Elder
 * or whoever keeps the event's cards or team. Only people on the event are told (they can
 * open it), once a day each. It also says which of them have the app at all, so that the
 * rest are asked by WhatsApp from the phone.
 */
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { churchDate } from '../../shared/attendance.js';
import { rightsFor, type PlanDoc } from '../../shared/planner.js';
import { askPush } from '../../shared/push.js';
import { claimsFrom, isElder } from '../../shared/roles.js';
import { send } from './push.js';

export const askComing = onCall({ region: 'africa-south1', maxInstances: 5 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const claims = claimsFrom(req.auth.token as Record<string, unknown>);
  if (!claims) throw new HttpsError('permission-denied', 'No access.');
  const planId = String(req.data?.planId ?? '');
  const people = (Array.isArray(req.data?.people) ? (req.data.people as unknown[]) : [])
    .map(String)
    .filter((x) => /^[\w-]{1,64}$/.test(x))
    .slice(0, 60);
  if (!/^[\w-]{1,64}$/.test(planId)) throw new HttpsError('invalid-argument', 'Which event?');

  const db = getFirestore();
  const plan = await db.doc(`plans/${planId}`).get();
  if (!plan.exists) throw new HttpsError('not-found', 'No such event.');
  const members = (plan.get('members') ?? {}) as PlanDoc['members'];
  const rights = rightsFor({ members }, claims.personId, isElder(claims.roles));
  if (!rights.has('tasks') && !rights.has('team')) throw new HttpsError('permission-denied', 'Not for this event.');

  // Their accounts, and whether a phone of theirs takes notifications.
  const uids = new Map<string, string[]>();
  for (let i = 0; i < people.length; i += 30)
    for (const u of (
      await db
        .collection('users')
        .where('personId', 'in', people.slice(i, i + 30))
        .get()
    ).docs)
      uids.set(String(u.get('personId')), [...(uids.get(String(u.get('personId'))) ?? []), u.id]);
  const app = [...uids.keys()];
  if (req.data?.send !== true) return { app, told: [], notYet: [] };

  const told: string[] = [];
  const notYet: string[] = [];
  const today = churchDate(Date.now());
  for (const [personId, ids] of uids) {
    // Let in a moment ago, and not arrived here yet: the app asks again.
    if (!(personId in members)) {
      notYet.push(personId);
      continue;
    }
    const marker = db.doc(`pushLog/ask_${planId}_${personId}_${today}`);
    const before = await marker.get();
    if (before.exists) {
      if (Number(before.get('sent') ?? 0) > 0) told.push(personId);
      continue;
    }
    const tokens = (await db.collection('pushTokens').where('uid', 'in', ids.slice(0, 30)).get()).docs.map((d) => d.id);
    if (!tokens.length) continue;
    const sent = await send(tokens, askPush(String(plan.get('title') ?? ''), String(plan.get('date') ?? '')));
    await marker.set({ at: FieldValue.serverTimestamp(), by: req.auth.uid, sent, to: tokens });
    if (sent) told.push(personId);
  }
  return { app, told, notYet };
});
