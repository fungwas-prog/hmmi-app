/**
 * Roles and what each one unlocks.
 *
 * This file is shared by the web app and Cloud Functions. The Firestore rules
 * (firestore.rules) enforce the same model on the server; tests in
 * tests/rules check that the two agree.
 *
 * Roles are stored as a custom claim on the person's sign-in token:
 *   { roles: Role[], personId: string, familyId: string | null }
 */

export const ROLES = ['member', 'usher', 'deacon', 'care', 'treasurer', 'elder', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export interface AccessClaims {
  roles: Role[];
  personId: string;
  familyId: string | null;
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Reads the HMMI claims from a decoded token's claims object. Anything malformed means "no access". */
export function claimsFrom(token: Record<string, unknown>): AccessClaims | null {
  const roles = token['roles'];
  const personId = token['personId'];
  const familyId = token['familyId'];
  if (!Array.isArray(roles) || typeof personId !== 'string' || personId === '') return null;
  const valid = roles.filter(isRole);
  if (valid.length === 0) return null;
  return {
    roles: valid,
    personId,
    familyId: typeof familyId === 'string' && familyId !== '' ? familyId : null,
  };
}

/*
 * Capability checks. Keep these in step with the functions of the same name in firestore.rules.
 * Elder sees everything except finance; Admin sees everything.
 */
export const has = (roles: readonly Role[], r: Role) => roles.includes(r);
export const isAdmin = (roles: readonly Role[]) => has(roles, 'admin');
export const isElder = (roles: readonly Role[]) => has(roles, 'elder') || isAdmin(roles);
/** Ushers and deacons check people in (as in Version 55). */
export const isUsher = (roles: readonly Role[]) => has(roles, 'usher') || has(roles, 'deacon') || isElder(roles);
/**
 * Who has the Check-In screen: the ushers and deacons. Elders see the Register, but not
 * Check-In, so nobody is checked in by accident; an Elder who serves at the door is also
 * given the Usher role.
 */
export const servesAtDoor = (roles: readonly Role[]) => has(roles, 'usher') || has(roles, 'deacon');
export const isCare = (roles: readonly Role[]) => has(roles, 'care') || isElder(roles);
export const isTreasurer = (roles: readonly Role[]) => has(roles, 'treasurer') || isAdmin(roles);

/** Roles an Elder may grant or remove. Treasurer and above are Admin-only. */
export const ELDER_GRANTABLE: readonly Role[] = ['member', 'usher', 'deacon', 'care'];

/** Sessions: everyone signs in again after 30 days; Treasurer and Admin after 7. */
export const SESSION_DAYS = 30;
export const STRONG_SESSION_DAYS = 7;

export function sessionDays(roles: readonly Role[]): number {
  return isTreasurer(roles) ? STRONG_SESSION_DAYS : SESSION_DAYS;
}

/** True when a session that started at authTimeSec has passed its limit at nowMs. */
export function sessionExpired(roles: readonly Role[], authTimeSec: number, nowMs: number): boolean {
  return nowMs / 1000 - authTimeSec >= sessionDays(roles) * 86_400;
}

/** The bottom tabs: five fixed tabs chosen by role, then More. */
export type Tab =
  | 'home'
  | 'checkin'
  | 'register'
  | 'finance'
  | 'expenses'
  | 'care'
  | 'people'
  | 'hymns'
  | 'bible'
  | 'messages'
  | 'deacons'
  | 'cells'
  | 'roles'
  | 'library'
  | 'admin'
  | 'planner'
  | 'guide'
  | 'more';

/**
 * Who reviews possible duplicates and merges two records into one. The ushers keep the
 * register, so for now it is theirs (and the Elders'). To give it back to the Elders
 * only, once the register is established: change this to isElder(roles), and
 * canMerge() in firestore.rules to isElder().
 */
export const canMerge = (roles: readonly Role[]) => isUsher(roles);

/** Anyone with a church role beyond member can ask for church money (Version 55's rule). */
export const isLeader = (roles: readonly Role[]) => roles.some((r) => r !== 'member');

/** Every screen this person can use, in order of importance. */
export function screensFor(roles: readonly Role[], grants: { usherMessages?: boolean } = {}): Tab[] {
  const wanted: Tab[] = ['home'];
  if (servesAtDoor(roles)) wanted.push('checkin');
  if (isUsher(roles)) wanted.push('register', 'people');
  if (isTreasurer(roles)) wanted.push('finance', 'expenses');
  if (isCare(roles)) wanted.push('care');
  wanted.push('hymns', 'bible');
  // Everyone can ask for prayer, help or a visit (Care), as in Version 55.
  wanted.push('care', 'library');
  // Everyone sees their own cell; its moderator keeps it; Elders see them all.
  wanted.push('cells');
  if (isLeader(roles)) wanted.push('expenses');
  // Everyone sees the plans open to them; leaders and Elders work on them.
  wanted.push('planner');
  // Anyone on a card may ask the Treasury for it (from the Planner): they follow their requests
  // and add receipts here (under More; new requests outside a plan stay with leaders).
  wanted.push('expenses');
  if (has(roles, 'deacon') || isElder(roles) || isTreasurer(roles)) wanted.push('deacons');
  if (isElder(roles)) wanted.push('messages', 'roles', 'admin');
  // For a time an Admin sets, ushers too send the thank-you messages after a service.
  else if (grants.usherMessages && isUsher(roles)) wanted.push('messages');
  // The user guide, for everyone.
  wanted.push('guide');
  return [...new Set(wanted)];
}

export function tabsFor(roles: readonly Role[], grants: { usherMessages?: boolean } = {}): Tab[] {
  return [...screensFor(roles, grants).slice(0, 4), 'more'];
}
