import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { claimsFrom, isAdmin, sessionExpired } from '../../shared/roles.js';
import { AccessError, applyAccessChange, parseAccessRequest, planAccessChange } from './access.js';

initializeApp();

// Johannesburg, the closest region to Lusaka. Keep in step with the Firestore location
// (africa-south1) and VITE_FUNCTIONS_REGION in the app's .env files.
setGlobalOptions({ region: 'africa-south1', maxInstances: 5 });

/** Links a Google account to a person and sets their roles. Elders and Admins only. */
export const setAccess = onCall({ enforceAppCheck: false }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const callerClaims = claimsFrom(req.auth.token as Record<string, unknown>);
  if (callerClaims && sessionExpired(callerClaims.roles, req.auth.token.auth_time, Date.now()))
    throw new HttpsError('unauthenticated', 'Your session has expired. Please sign in again.');

  const parsed = parseAccessRequest(req.data);
  if (!parsed.ok) throw new HttpsError(parsed.code, parsed.message);

  const auth = getAuth();
  const target = await auth.getUserByEmail(parsed.request.email).catch(() => null);
  if (!target) {
    // Not signed in yet: keep the access waiting; claimAccess applies it on their first sign-in.
    const plan = planAccessChange(
      { uid: req.auth.uid, claims: callerClaims },
      { uid: '', current: null },
      parsed.request,
    );
    if (!plan.ok) throw new HttpsError(plan.code, plan.message);
    if (plan.request.roles.length === 0) {
      await getFirestore().doc(`pendingAccess/${plan.request.email}`).delete();
      return { pending: false, removed: true };
    }
    const person = await getFirestore().doc(`people/${plan.request.personId}`).get();
    if (!person.exists) throw new HttpsError('not-found', `No person with id ${plan.request.personId}.`);
    await getFirestore().doc(`pendingAccess/${plan.request.email}`).set({
      personId: plan.request.personId,
      familyId: plan.request.familyId,
      roles: plan.request.roles,
      source: 'setAccess',
      by: req.auth.uid,
      writtenAt: new Date(),
    });
    return { pending: true, roles: plan.request.roles };
  }

  const plan = planAccessChange(
    { uid: req.auth.uid, claims: callerClaims },
    { uid: target.uid, current: claimsFrom(target.customClaims ?? {}) },
    parsed.request,
  );
  if (!plan.ok) throw new HttpsError(plan.code, plan.message);

  try {
    await applyAccessChange(getFirestore(), auth, target.uid, plan.request, req.auth.uid);
  } catch (e) {
    if (e instanceof AccessError) throw new HttpsError(e.code, e.message);
    throw e;
  }
  return { uid: target.uid, roles: plan.request.roles };
});

/**
 * First sign-in after the migration: if the Sheet listed this verified Google
 * email on a member's record, link the account to that person with their
 * roster roles (pendingAccess/{email}, written by migrate-sheet).
 */
export const claimAccess = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const email = String(req.auth.token.email ?? '').toLowerCase();
  if (!email || req.auth.token.email_verified !== true) return { claimed: false };
  // Already linked (perhaps changed since by an Elder): leave it alone.
  if (claimsFrom(req.auth.token as Record<string, unknown>)) return { claimed: false };
  const db = getFirestore();
  const pending = await db.doc(`pendingAccess/${email}`).get();
  if (!pending.exists || pending.get('appliedTo')) return { claimed: false };
  const parsed = parseAccessRequest({
    email,
    personId: pending.get('personId'),
    familyId: pending.get('familyId') ?? null,
    roles: pending.get('roles') ?? ['member'],
  });
  if (!parsed.ok || parsed.request.roles.length === 0) return { claimed: false };
  try {
    await applyAccessChange(db, getAuth(), req.auth.uid, parsed.request, 'migration');
  } catch (e) {
    if (e instanceof AccessError) return { claimed: false, reason: e.message };
    throw e;
  }
  await pending.ref.update({ appliedTo: req.auth.uid, appliedAt: new Date() });
  return { claimed: true, roles: parsed.request.roles };
});

/**
 * Signs an account out on every phone (a lost or stolen phone). Admins for anyone;
 * anyone for themselves. Revoking stops new sign-in tokens; signedOutAt tells the
 * app on each phone to wipe its data and sign out as soon as it is online.
 */
export const signOutDevices = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const claims = claimsFrom(req.auth.token as Record<string, unknown>);
  const target = typeof req.data?.uid === 'string' ? req.data.uid : req.auth.uid;
  if (target !== req.auth.uid && !(claims && isAdmin(claims.roles)))
    throw new HttpsError('permission-denied', 'Only an Admin can sign out someone else.');
  const auth = getAuth();
  await auth.getUser(target).catch(() => {
    throw new HttpsError('not-found', 'No such account.');
  });
  await auth.revokeRefreshTokens(target);
  // And it stops taking notifications.
  const tokens = await getFirestore().collection('pushTokens').where('uid', '==', target).get();
  await Promise.all(tokens.docs.map((d) => d.ref.delete()));
  await getFirestore()
    .doc(`users/${target}`)
    .set({ signedOutAt: FieldValue.serverTimestamp(), signedOutBy: req.auth.uid }, { merge: true });
  return { ok: true };
});
export { notify } from './push.js';
export { askComing } from './ask.js';
export { morningNow, morningTimer } from './morning.js';
export { refreshProject } from './projects.js';
export { refreshTreasury } from './treasury.js';
export { confirmMoney, moneyToConfirm } from './confirm.js';

/**
 * For testing (the Test copy only): an Admin signs in as another account, to see the
 * app as that person does: the Treasurer's approvals, a member's screens. Refused on
 * the live project, where it would let someone act in another's name. Each use is
 * recorded in impersonations.
 */
const TEST_PROJECTS = ['hmmi-activity-book-test', 'demo-hmmi'];
export const signInAs = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const project = process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT ?? '';
  if (!TEST_PROJECTS.includes(project))
    throw new HttpsError('failed-precondition', 'Signing in as someone else is only on the test copy.');
  const claims = claimsFrom(req.auth.token as Record<string, unknown>);
  if (!claims || !isAdmin(claims.roles)) throw new HttpsError('permission-denied', 'For Admins.');
  const target = typeof req.data?.uid === 'string' ? req.data.uid : '';
  const user = await getAuth()
    .getUser(target)
    .catch(() => null);
  if (!user) throw new HttpsError('not-found', 'No such account.');
  const token = await getAuth().createCustomToken(target, { testAs: true });
  await getFirestore()
    .collection('impersonations')
    .add({ by: req.auth.uid, as: target, email: user.email ?? null, at: FieldValue.serverTimestamp() });
  return { token, email: user.email ?? null };
});
