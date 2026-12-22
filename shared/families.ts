/**
 * Families to suggest: people with no family yet who are linked in the family tree to someone
 * in one, or who share a surname. Only suggestions: a shared surname is not always a family.
 */
import { parseName } from './duplicates.js';

export interface FamilyPerson {
  id: string;
  name: string;
  familyId: string | null;
  status: string;
  fatherId: string | null;
  motherId: string | null;
  spouseIds: string[];
}
export interface FamilySuggestion<P> {
  key: string;
  /** The family they may belong to, or null to start one. */
  familyId: string | null;
  /** Its name (for a new one, from the surname). */
  name: string;
  people: P[];
  why: 'tree' | 'surname';
}

/** A surname as its owner writes it ('' when the record has one name only). */
export function surname(name: string): string {
  const own = parseName(name).own;
  if (own.length < 2) return '';
  const s = own[own.length - 1]!;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function suggestFamilies<P extends FamilyPerson>(
  people: readonly P[],
  families: ReadonlyMap<string, { name: string }>,
  hidden: ReadonlySet<string> = new Set(),
): FamilySuggestion<P>[] {
  const here = people.filter((p) => p.status === 'active' || p.status === 'inactive');
  const by = new Map(people.map((p) => [p.id, p]));
  const loose = here.filter((p) => !p.familyId || !families.has(p.familyId));
  const out: FamilySuggestion<P>[] = [];
  const placed = new Set<string>();

  // Linked in the family tree to someone in a family (either way round).
  const tree = new Map<string, P[]>();
  for (const p of loose) {
    const kin = [
      ...p.spouseIds,
      p.fatherId,
      p.motherId,
      ...people
        .filter((x) => x.fatherId === p.id || x.motherId === p.id || x.spouseIds.includes(p.id))
        .map((x) => x.id),
    ];
    const f = kin.map((id) => (id ? by.get(id)?.familyId : null)).find((id) => id && families.has(id));
    if (!f) continue;
    tree.set(f, [...(tree.get(f) ?? []), p]);
    placed.add(p.id);
  }
  for (const [f, list] of tree)
    out.push({ key: `tree:${f}`, familyId: f, name: families.get(f)!.name, people: list, why: 'tree' });

  // The same surname: a family with someone of that name, else a new one of two or more.
  const names = new Map<string, P[]>();
  for (const p of loose) {
    const s = surname(p.name);
    if (s && !placed.has(p.id)) names.set(s, [...(names.get(s) ?? []), p]);
  }
  for (const [s, list] of names) {
    const same = [
      ...new Set(
        people.filter((p) => p.familyId && families.has(p.familyId) && surname(p.name) === s).map((p) => p.familyId!),
      ),
    ];
    for (const f of same)
      out.push({ key: `name:${s}:${f}`, familyId: f, name: families.get(f)!.name, people: list, why: 'surname' });
    if (!same.length && list.length > 1)
      out.push({ key: `name:${s}`, familyId: null, name: `${s} family`, people: list, why: 'surname' });
  }
  return out.filter((x) => !hidden.has(x.key)).sort((a, b) => a.name.localeCompare(b.name));
}
