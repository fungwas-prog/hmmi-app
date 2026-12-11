/**
 * Linking a Google account to a person, and setting that person's roles.
 *
 * planAccessChange is pure, so who-may-grant-what is unit-tested without
 * Firebase. applyAccessChange does the writes.
 */
import type { Auth } from 'firebase-admin/auth';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ELDER_GRANTABLE, isAdmin, isElder, isRole, type AccessClaims, type Role } from '../../shared/roles.js';

export interface AccessRequest {
  email: string;
  personId: string;
  familyId: string | null;
  /** An empty list removes all access and signs the account out everywhere. */
  roles: Role[];
}

export type PlanResult =
  { ok: true; request: AccessRequest } | { ok: false; code: 'invalid-argument' | 'permission-denied'; message: string };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Checks the shape of untrusted input from the app. */
export function parseAccessRequest(input: unknown): PlanResult {
  const bad = (message: string): PlanResult => ({ ok: false, code: 'invalid-argument', message });
  if (typeof input !== 'object' || input === null) return bad('Expected an object.');
  const { email: rawEmail, personId, familyId, roles } = input as Record<string, unknown>;
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 200) return bad('A valid email address is needed.');
  if (typeof personId !== 'string' || !ID.test(personId)) return bad('A valid person id is needed.');
  if (familyId !== null && familyId !== undefined && (typeof familyId !== 'string' || !ID.test(familyId)))
    return bad('The family id is not valid.');
  if (!Array.isArray(roles) || !roles.every(isRole)) return bad('Roles must be a list of known roles.');
  const unique = [...new Set(roles)];
  // Every role includes being a member.
  if (unique.length > 0 && !unique.includes('member')) unique.unshift('member');
  return {
    ok: true,
    request: { email, personId, familyId: familyId ?? null, roles: unique },
  };
}

/**
 * Who may grant what:
 *  - Admins may set any roles, except remove Admin from themselves (so the church is never locked out).
 *  - Elders may grant or remove Member, Usher and Care only, never on their own account,
 *    and never on an account that already holds a higher role.
 *  - Everyone else may not change access.
 */
export function planAccessChange(
  caller: { uid: string; claims: AccessClaims | null },
  target: { uid: string; current: AccessClaims | null },
  request: AccessRequest,
): PlanResult {
  const deny = (message: string): PlanResult => ({ ok: false, code: 'permission-denied', message });
  const callerRoles = caller.claims?.roles ?? [];
  const self = caller.uid === target.uid;

  if (isAdmin(callerRoles)) {
    if (self && !request.roles.includes('admin')) return deny('An Admin cannot remove their own Admin role.');
    return { ok: true, request };
  }
  if (isElder(callerRoles)) {
    if (self) return deny('Elders cannot change their own roles. Ask an Admin.');
    const allowed = (r: Role) => ELDER_GRANTABLE.includes(r);
    if (!(target.current?.roles ?? []).every(allowed)) return deny('This account has a role only an Admin can change.');
    if (!request.roles.every(allowed)) return deny('Elders can grant Member, Usher and Care only.');
    return { ok: true, request };
  }
  return deny('Only Elders and Admins can change access.');
}

export class AccessError extends Error {
  constructor(
    readonly code: 'not-found' | 'already-exists' | 'failed-precondition',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Applies a planned change. The account must have signed in once, so it exists.
 * personLinks/{personId} enforces one Google account per person.
 */
export async function applyAccessChange(
  db: Firestore,
  auth: Auth,
  targetUid: string,
  request: AccessRequest,
  byUid: string,
): Promise<void> {
  const person = await db.doc(`people/${request.personId}`).get();
  if (!person.exists) throw new AccessError('not-found', `No person with id ${request.personId}.`);

  const userRef = db.doc(`users/${targetUid}`);
  const linkRef = db.doc(`personLinks/${request.personId}`);
  const removing = request.roles.length === 0;

  await db.runTransaction(async (tx) => {
    const [link, user] = await Promise.all([tx.get(linkRef), tx.get(userRef)]);
    const linkedUid = link.get('uid') as string | undefined;
    if (link.exists && linkedUid !== targetUid)
      throw new AccessError('already-exists', 'This person is already linked to another Google account.');

    const previousPerson = user.get('personId') as string | undefined;
    if (previousPerson && previousPerson !== request.personId) tx.delete(db.doc(`personLinks/${previousPerson}`));

    if (removing) tx.delete(linkRef);
    else tx.set(linkRef, { uid: targetUid, updatedAt: FieldValue.serverTimestamp(), updatedBy: byUid });

    tx.set(userRef, {
      email: request.email,
      personId: removing ? null : request.personId,
      familyId: removing ? null : request.familyId,
      roles: request.roles,
      // The app watches this field and refreshes its token when it changes.
      claimsUpdatedAt: FieldValue.serverTimestamp(),
      updatedBy: byUid,
    });
  });

  if (removing) {
    await auth.setCustomUserClaims(targetUid, null);
    await auth.revokeRefreshTokens(targetUid);
  } else {
    await auth.setCustomUserClaims(targetUid, {
      roles: request.roles,
      personId: request.personId,
      familyId: request.familyId,
    });
  }
}
