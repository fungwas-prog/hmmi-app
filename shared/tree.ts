/**
 * Family trees: each person may name a father, a mother and spouses (people on the
 * roll, in any household). Everything else (children, brothers and sisters,
 * grandparents, grandchildren) follows from those links.
 */

export interface TreePerson {
  id: string;
  name: string;
  gender: 'Male' | 'Female' | null;
  fatherId: string | null;
  motherId: string | null;
  spouseIds: string[];
  familyId: string | null;
  familyRole: string | null;
}

export interface Relatives {
  grandparents: TreePerson[];
  parents: TreePerson[];
  spouses: TreePerson[];
  siblings: TreePerson[];
  children: TreePerson[];
  grandchildren: TreePerson[];
}

const byName = (a: TreePerson, b: TreePerson) => a.name.localeCompare(b.name);

export function parentsOf(all: ReadonlyMap<string, TreePerson>, p: TreePerson): TreePerson[] {
  return [p.fatherId, p.motherId].map((id) => (id ? all.get(id) : undefined)).filter((x): x is TreePerson => !!x);
}

export function childrenOf(all: ReadonlyMap<string, TreePerson>, id: string): TreePerson[] {
  return [...all.values()].filter((c) => c.fatherId === id || c.motherId === id).sort(byName);
}

export function relatives(all: ReadonlyMap<string, TreePerson>, id: string): Relatives | null {
  const p = all.get(id);
  if (!p) return null;
  const parents = parentsOf(all, p);
  const grandparents = parents.flatMap((x) => parentsOf(all, x));
  // Spouses are recorded on both sides, but one side is enough.
  const spouses = [...all.values()]
    .filter((s) => s.id !== id && (p.spouseIds.includes(s.id) || s.spouseIds.includes(id)))
    .sort(byName);
  const parentIds = new Set(parents.map((x) => x.id));
  const siblings = [...all.values()]
    .filter(
      (s) => s.id !== id && ((s.fatherId && parentIds.has(s.fatherId)) || (s.motherId && parentIds.has(s.motherId))),
    )
    .sort(byName);
  const children = childrenOf(all, id);
  const grandchildren = children.flatMap((c) => childrenOf(all, c.id));
  return { grandparents, parents, spouses, siblings, children, grandchildren };
}

/** True if `ancestorId` would become a parent of one of their own ancestors. */
export function wouldLoop(all: ReadonlyMap<string, TreePerson>, childId: string, parentId: string): boolean {
  if (childId === parentId) return true;
  const seen = new Set<string>();
  const stack = [parentId];
  while (stack.length) {
    const cur = all.get(stack.pop()!);
    if (!cur || seen.has(cur.id)) continue;
    seen.add(cur.id);
    for (const up of [cur.fatherId, cur.motherId]) {
      if (up === childId) return true;
      if (up) stack.push(up);
    }
  }
  return false;
}

export interface LinkChange {
  id: string;
  fatherId?: string;
  motherId?: string;
  spouseIds?: string[];
}

/**
 * Links a household can fill in from its roles: the head and spouse are married, and
 * the children are theirs (father and mother by gender). Links already set are kept.
 */
export function householdLinks(members: readonly TreePerson[]): LinkChange[] {
  const head = members.find((m) => m.familyRole === 'head');
  const spouse = members.find((m) => m.familyRole === 'spouse');
  const out = new Map<string, LinkChange>();
  const change = (id: string) => out.get(id) ?? out.set(id, { id }).get(id)!;
  if (head && spouse) {
    if (!head.spouseIds.includes(spouse.id)) change(head.id).spouseIds = [...head.spouseIds, spouse.id];
    if (!spouse.spouseIds.includes(head.id)) change(spouse.id).spouseIds = [...spouse.spouseIds, head.id];
  }
  const parents = [head, spouse].filter((x): x is TreePerson => !!x);
  const father = parents.find((x) => x.gender === 'Male');
  const mother = parents.find((x) => x.gender === 'Female');
  for (const c of members.filter((m) => m.familyRole === 'child')) {
    if (father && !c.fatherId) change(c.id).fatherId = father.id;
    if (mother && !c.motherId) change(c.id).motherId = mother.id;
  }
  return [...out.values()];
}
