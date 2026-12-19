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

/**
 * How the church addresses someone: Bana / Bashi (the mother / father of a child, by the
 * child's name), or a title (Br, Sr, Mrs, Apostle…) with the name used with it. Kept
 * beside the person's own name, never instead of it, and searched like a name.
 */
export const ADDRESS_FORMS = [
  'Bana',
  'Bashi',
  'Br',
  'Sr',
  'Mr',
  'Mrs',
  'Apostle',
  'Elder',
  'Pastor',
  'Deacon',
] as const;
export type AddressForm = (typeof ADDRESS_FORMS)[number];
export const ADDRESS_LABEL: Record<AddressForm, string> = {
  Bana: 'Bana (mother of …)',
  Bashi: 'Bashi (father of …)',
  Br: 'Br (Brother)',
  Sr: 'Sr (Sister)',
  Mr: 'Mr',
  Mrs: 'Mrs',
  Apostle: 'Apostle',
  Elder: 'Elder',
  Pastor: 'Pastor',
  Deacon: 'Deacon',
};
/** Bana and Bashi take the child's name; the others the name used with the title. */
export const takesChild = (f: AddressForm | '') => f === 'Bana' || f === 'Bashi';

/** "Bana" + "ruth" -> "Bana Ruth"; a form alone, or nothing. */
export function knownAs(form: AddressForm | '', with_: string): string {
  const w = with_.trim().replace(/\s+/g, ' ');
  const name = w.replace(/\b\p{Ll}/gu, (c) => c.toUpperCase());
  return form ? [form, name].filter(Boolean).join(' ').slice(0, 80) : name.slice(0, 80);
}

/** "Bana Ruth" -> { form: 'Bana', with: 'Ruth' }; a form not in the list stays as text. */
export function splitKnownAs(text: string | null | undefined): { form: AddressForm | ''; with: string } {
  const t = (text ?? '').trim();
  const first = t.split(/\s+/)[0] ?? '';
  const form = ADDRESS_FORMS.find((f) => f.toLowerCase() === first.toLowerCase());
  return form ? { form, with: t.slice(first.length).trim() } : { form: '', with: t };
}

/** Matches a search against the name and the name the church uses. */
export const matchesName = (p: { name: string; knownAs?: string | null }, needle: string) =>
  p.name.toLowerCase().includes(needle) || (p.knownAs ?? '').toLowerCase().includes(needle);

/** What someone typed, as a name to compare ("  Ann  BANDA " -> "ann banda"). */
const tidy = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * The people a search could mean, best first: names that start with it (or any word of the
 * name that does), then names that only contain it; also by the name the church uses and by
 * the last digits of a phone number. At most `limit`.
 */
export function findPeople<T extends { name: string; knownAs?: string | null; phone?: string | null }>(
  people: readonly T[],
  text: string,
  limit = 8,
): T[] {
  const needle = tidy(text);
  if (!needle) return [];
  const digits = needle.replace(/\D/g, '');
  const rank = (p: T): number => {
    const name = tidy(p.name);
    const known = tidy(p.knownAs ?? '');
    if (name.startsWith(needle) || known.startsWith(needle)) return 0;
    if (name.split(' ').some((w) => w.startsWith(needle)) || known.split(' ').some((w) => w.startsWith(needle)))
      return 1;
    if (name.includes(needle) || known.includes(needle)) return 2;
    if (digits.length >= 4 && (p.phone ?? '').replace(/\D/g, '').endsWith(digits)) return 3;
    return 9;
  };
  return people
    .map((p) => [rank(p), p] as const)
    .filter(([r]) => r < 9)
    .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name))
    .slice(0, limit)
    .map(([, p]) => p);
}

/** Everyone whose name is exactly what was typed (more than one: it needs choosing). */
export function exactPeople<T extends { name: string }>(people: readonly T[], text: string): T[] {
  const needle = tidy(text);
  return needle ? people.filter((p) => tidy(p.name) === needle) : [];
}
