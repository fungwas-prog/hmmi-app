/** People and families. Keep in step with match /people and /families in firestore.rules. */

export const FAMILY_ROLES = [
  'head',
  'spouse',
  'adult_child',
  'child',
  'in_law',
  'dependant',
  'relative',
  'other',
] as const;
export type FamilyRole = (typeof FAMILY_ROLES)[number];
export const FAMILY_ROLE_LABEL: Record<FamilyRole, string> = {
  head: 'Head of family',
  spouse: 'Spouse',
  adult_child: 'Grown-up child (at home)',
  child: 'Child',
  in_law: 'In-law',
  dependant: 'Dependant',
  relative: 'Relative',
  other: 'Other',
};

/**
 * As in Version 55: Active, Inactive, Transferred, Deceased; and Family only, for a
 * relative in a family tree who is not part of the church. Missing means active.
 */
export const STATUSES = ['active', 'inactive', 'transferred', 'deceased', 'relative'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  active: 'Active',
  inactive: 'Inactive',
  transferred: 'Transferred',
  deceased: 'Deceased',
  relative: 'Family only (not a member)',
};

/** Shown on Check-In: everyone except those who have left, passed away, or are only in a family tree. */
export const onRoll = (status: Status | null | undefined) =>
  status !== 'transferred' && status !== 'deceased' && status !== 'relative';

/** Head first, then spouse, children, relatives, others, then those without a role; by name within each. */
export function byFamilyRole<T extends { familyRole: FamilyRole | null; name: string }>(a: T, b: T): number {
  const rank = (r: FamilyRole | null) => (r ? FAMILY_ROLES.indexOf(r) : FAMILY_ROLES.length);
  return rank(a.familyRole) - rank(b.familyRole) || a.name.localeCompare(b.name);
}

/**
 * Where each merged record's attendance belongs: duplicate id -> the record it was
 * merged into (following a chain, A -> B -> C, to the end; a loop stops where it began).
 */
export function mergeTargets(merged: ReadonlyMap<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const id of merged.keys()) {
    let to = merged.get(id)!;
    const seen = new Set([id]);
    while (merged.has(to) && !seen.has(to)) {
      seen.add(to);
      to = merged.get(to)!;
    }
    out.set(id, to);
  }
  return out;
}
