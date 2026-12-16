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

/** Husbands or wives: recorded on both people, but one side is enough. */
export function spousesOf(all: ReadonlyMap<string, TreePerson>, id: string): TreePerson[] {
  const p = all.get(id);
  if (!p) return [];
  return [...all.values()]
    .filter((s) => s.id !== id && (p.spouseIds.includes(s.id) || s.spouseIds.includes(id)))
    .sort(byName);
}

export function relatives(all: ReadonlyMap<string, TreePerson>, id: string): Relatives | null {
  const p = all.get(id);
  if (!p) return null;
  const parents = parentsOf(all, p);
  const grandparents = parents.flatMap((x) => parentsOf(all, x));
  const spouses = spousesOf(all, id);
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
 * the children (young or grown up) are theirs, father and mother by gender. Links already
 * set are kept, and a grandchild whose parent also lives in the house is left to them.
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
  const parentIds = new Set(parents.map((x) => x.id));
  const here = new Set(members.map((m) => m.id));
  const otherParentHere = (id: string | null) => !!id && here.has(id) && !parentIds.has(id);
  const father = parents.find((x) => x.gender === 'Male');
  const mother = parents.find((x) => x.gender === 'Female');
  for (const c of members.filter((m) => m.familyRole === 'child' || m.familyRole === 'adult_child')) {
    if (otherParentHere(c.fatherId) || otherParentHere(c.motherId)) continue;
    if (father && !c.fatherId) change(c.id).fatherId = father.id;
    if (mother && !c.motherId) change(c.id).motherId = mother.id;
  }
  return [...out.values()];
}

/** The head or spouse whose gender is not set, when there are children to link as theirs. */
export function missingGender(members: readonly TreePerson[]): TreePerson[] {
  if (!members.some((m) => m.familyRole === 'child' || m.familyRole === 'adult_child')) return [];
  return members.filter((m) => (m.familyRole === 'head' || m.familyRole === 'spouse') && !m.gender);
}

/** A name for a newly married couple's household, as families are named: "Phiri family". */
export function coupleFamilyName(a: Pick<TreePerson, 'name' | 'gender'>, b: Pick<TreePerson, 'name' | 'gender'>) {
  const husband = a.gender === 'Male' ? a : b.gender === 'Male' ? b : a;
  const surname = husband.name.trim().split(/\s+/).at(-1) ?? '';
  return surname ? `${surname} family` : 'New family';
}
