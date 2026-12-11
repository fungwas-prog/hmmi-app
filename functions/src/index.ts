import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { claimsFrom, sessionExpired } from '../../shared/roles.js';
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
  if (!target)
    throw new HttpsError('not-found', 'No account with that email. Ask them to sign in to the app once first.');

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
