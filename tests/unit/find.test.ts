import { describe, expect, it } from 'vitest';
import { alreadyOnRoll } from '../../shared/duplicates';
import { suggestFamilies, surname, type FamilyPerson } from '../../shared/families';
import { findRef, findTitles, hymnNumber, moneyNumbers } from '../../shared/find';

describe('one search for the app', () => {
  it('reads a verse that exists', () => {
    expect(findRef('John 3:16')?.label).toBe('John 3:16');
    expect(findRef('ps 23')?.ref).toMatchObject({ book: 19, chapter: 23 });
    expect(findRef('John 40')).toBeNull();
    expect(findRef('jo')).toBeNull();
    expect(findRef('Joel Ngwira')).toBeNull();
  });
  it('reads hymn numbers', () => {
    expect(hymnNumber('hymn 12')).toBe(12);
    expect(hymnNumber('12')).toBe(12);
    expect(hymnNumber('2026')).toBeNull();
    expect(hymnNumber('John 3')).toBeNull();
  });
  it('reads money numbers, whole or by their end', () => {
    expect(moneyNumbers('r2026-7kq4m', '2026-12-22')).toEqual({ receipts: ['R2026-7KQ4M'], requests: [] });
    expect(moneyNumbers('REQ-2026-7KQ4M', '2026-12-22').requests).toEqual(['REQ-2026-7KQ4M']);
    expect(moneyNumbers('7kq4m', '2026-12-22')).toEqual({
      receipts: ['R2026-7KQ4M', 'C2026-7KQ4M', 'R2025-7KQ4M', 'C2025-7KQ4M'],
      requests: ['REQ-2026-7KQ4M', 'REQ-2025-7KQ4M'],
    });
    // A five-letter word is not a number.
    expect(moneyNumbers('Peter', '2026-12-22').receipts).toEqual([]);
  });
  it('finds titles holding every word', () => {
    const list = ['Hire the generator', 'Generator fuel', 'Food'].map((title) => ({ title }));
    expect(findTitles(list, 'gen').map((x) => x.title)).toEqual(['Generator fuel', 'Hire the generator']);
    expect(findTitles(list, 'fuel gen').map((x) => x.title)).toEqual(['Generator fuel']);
  });
});

describe('already on the roll', () => {
  const p = (id: string, name: string, phone: string | null = null) => ({ id, name, phone });
  const roll = [
    p('1', 'Joel Banda Ngwira', '0977000111'),
    p('2', 'Sr Mirriam Mukumbi'),
    p('3', 'Bana Ruth'),
    p('4', 'Ruth'),
  ];
  const ids = (n: string, t = '') => alreadyOnRoll(roll, n, t).map((m) => [m.person.id, m.sure]);
  it('knows the same name in any order, a shorter form, a near spelling, or the same phone', () => {
    expect(ids('Mukumbi Mirriam')).toEqual([['2', true]]);
    expect(ids('Joel Ngwira')).toEqual([['1', false]]);
    expect(ids('Miriam Mukumbi')).toEqual([['2', false]]);
    expect(ids('Someone Else', '+260 977 000 111')).toEqual([['1', true]]);
  });
  it('says nothing for one name alone, or someone new', () => {
    expect(ids('Ruth')).toEqual([]);
    expect(ids('Ruth Mwale')).toEqual([]);
  });
});

describe('families to suggest', () => {
  const p = (
    id: string,
    name: string,
    familyId: string | null = null,
    more: Partial<FamilyPerson> = {},
  ): FamilyPerson => ({
    id,
    name,
    familyId,
    status: 'active',
    fatherId: null,
    motherId: null,
    spouseIds: [],
    ...more,
  });
  const fams = new Map([['f1', { name: 'Phiri family' }]]);
  it('takes the surname without the form of respect', () => {
    expect(surname('Br Alex Mwale')).toBe('Mwale');
    expect(surname('Mr Nyirongo')).toBe('');
    expect(surname('Bana Ruth')).toBe('');
  });
  it('joins a family there is, or starts one of two or more', () => {
    const list = suggestFamilies(
      [p('a', 'Ann Phiri', 'f1'), p('b', 'Ben Phiri'), p('c', 'Cy Mwale'), p('d', 'Di Mwale'), p('e', 'Ed Zulu')],
      fams,
    );
    expect(list.map((s) => [s.name, s.familyId, s.people.map((x) => x.id)])).toEqual([
      ['Mwale family', null, ['c', 'd']],
      ['Phiri family', 'f1', ['b']],
    ]);
    expect(suggestFamilies([p('c', 'Cy Mwale'), p('d', 'Di Mwale')], fams, new Set(['name:Mwale']))).toEqual([]);
  });
  it('uses the family tree before the surname, and leaves out those who left', () => {
    const list = suggestFamilies(
      [
        p('a', 'Ann Phiri', 'f1', { spouseIds: ['z'] }),
        p('z', 'Zed Phiri'),
        p('g', 'Gil Phiri', null, { status: 'transferred' }),
      ],
      fams,
    );
    expect(list.map((s) => [s.why, s.people.map((x) => x.id)])).toEqual([['tree', ['z']]]);
  });
});
