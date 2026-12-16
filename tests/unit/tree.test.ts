import { describe, expect, it } from 'vitest';
import {
  coupleFamilyName,
  householdLinks,
  missingGender,
  relatives,
  spousesOf,
  wouldLoop,
  type TreePerson,
} from '../../shared/tree';

const p = (id: string, extra: Partial<TreePerson> = {}): TreePerson => ({
  id,
  name: id,
  gender: null,
  fatherId: null,
  motherId: null,
  spouseIds: [],
  familyId: null,
  familyRole: null,
  ...extra,
});

const people = [
  p('grandpa', { gender: 'Male' }),
  p('joseph', { gender: 'Male', fatherId: 'grandpa', spouseIds: ['ruth'] }),
  p('ruth', { gender: 'Female' }),
  p('uncle', { gender: 'Male', fatherId: 'grandpa' }),
  p('daniel', { fatherId: 'joseph', motherId: 'ruth' }),
  p('esther', { motherId: 'ruth' }),
  p('baby', { fatherId: 'daniel' }),
];
const all = new Map(people.map((x) => [x.id, x]));
const ids = (xs: TreePerson[]) => xs.map((x) => x.id);

describe('family trees', () => {
  it('works out every relative from fathers, mothers and spouses', () => {
    const r = relatives(all, 'daniel')!;
    expect(ids(r.parents)).toEqual(['joseph', 'ruth']);
    expect(ids(r.grandparents)).toEqual(['grandpa']);
    expect(ids(r.siblings)).toEqual(['esther']);
    expect(ids(r.children)).toEqual(['baby']);
    const j = relatives(all, 'joseph')!;
    expect(ids(j.spouses)).toEqual(['ruth']);
    expect(ids(j.siblings)).toEqual(['uncle']);
    expect(ids(j.grandchildren)).toEqual(['baby']);
    // A spouse recorded on one side shows on both.
    expect(ids(relatives(all, 'ruth')!.spouses)).toEqual(['joseph']);
  });

  it('refuses to make someone their own ancestor', () => {
    expect(wouldLoop(all, 'grandpa', 'baby')).toBe(true);
    expect(wouldLoop(all, 'baby', 'baby')).toBe(true);
    expect(wouldLoop(all, 'baby', 'esther')).toBe(false);
  });

  it('fills in a household’s links from its roles', () => {
    const home = [
      p('h', { gender: 'Male', familyRole: 'head' }),
      p('s', { gender: 'Female', familyRole: 'spouse' }),
      p('c1', { familyRole: 'child' }),
      p('c2', { familyRole: 'adult_child', fatherId: 'someone-else' }),
      p('grandchild', { familyRole: 'child', fatherId: 'c2' }),
      p('inlaw', { familyRole: 'in_law' }),
      p('r', { familyRole: 'relative' }),
    ];
    expect(householdLinks(home)).toEqual([
      { id: 'h', spouseIds: ['s'] },
      { id: 's', spouseIds: ['h'] },
      { id: 'c1', fatherId: 'h', motherId: 's' },
      { id: 'c2', motherId: 's' },
    ]);
  });

  it('finds husbands and wives from either side', () => {
    const both = new Map([p('a', { spouseIds: ['b'] }), p('b')].map((x) => [x.id, x]));
    expect(ids(spousesOf(both, 'a'))).toEqual(['b']);
    expect(ids(spousesOf(both, 'b'))).toEqual(['a']);
  });

  it('asks for the gender of a head or spouse when children are to be linked', () => {
    const home = [
      p('h', { familyRole: 'head' }),
      p('s', { gender: 'Female', familyRole: 'spouse' }),
      p('c', { familyRole: 'child' }),
    ];
    expect(ids(missingGender(home))).toEqual(['h']);
    expect(missingGender(home.slice(0, 2))).toEqual([]);
  });

  it('names a new couple’s family as families are named', () => {
    const chanda = { name: 'Chanda Phiri', gender: 'Male' as const };
    const mutale = { name: 'Mutale Banda', gender: 'Female' as const };
    expect(coupleFamilyName(chanda, mutale)).toBe('Phiri family');
    expect(coupleFamilyName(mutale, chanda)).toBe('Phiri family');
  });
});
