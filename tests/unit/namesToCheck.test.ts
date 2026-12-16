import { describe, expect, it } from 'vitest';
import { callName, findDuplicates, nameKey, namesToCheck, parseName } from '../../shared/duplicates';

const p = (id: string, name: string) => ({ id, name, phone: null, kind: 'member' as const });

describe('names: forms of respect and names to check', () => {
  it('leaves titles out, and reads Bana / Bashi as mother / father of', () => {
    expect(nameKey('Sr Mirriam Mukumbi')).toBe(nameKey('Mirriam Mukumbi'));
    expect(nameKey('Mrs Antwanyi')).toBe('antwanyi');
    expect(parseName('Bana Ruth')).toEqual({ own: [], parentOf: { role: 'mother', child: 'ruth' } });
    expect(parseName('Bashi Joel')).toEqual({ own: [], parentOf: { role: 'father', child: 'joel' } });
    expect(parseName('Bana')).toEqual({ own: [], parentOf: null });
  });
  it('finds the same person written with and without a title', () => {
    const pairs = findDuplicates([p('a', 'Sr Mirriam Mukumbi'), p('b', 'Mirriam Mukumbi')]);
    expect(pairs.map((x) => x.reason)).toEqual(['same-name']);
    // "Bana Mirriam" is not Mirriam herself.
    expect(findDuplicates([p('a', 'Bana Mirriam'), p('b', 'Mirriam')])).toEqual([]);
    // Titles alone are not a name to match on.
    expect(findDuplicates([p('a', 'BANA Apostle'), p('b', 'Bana')])).toEqual([]);
  });
  it('lists names to check, with who they might be', () => {
    const roll = [
      p('k', 'Kalenga'),
      p('mk', 'Martha Kalenga'),
      p('ck', 'Comfort Kalenga'),
      p('b', 'Bana'),
      p('br', 'Bana Ruth'),
      p('r1', 'Ruth Makungu'),
      p('r2', 'Ruth Bwalya'),
      p('ok', 'Grace Banda'),
      p('jo', 'Jo'),
    ];
    const checks = namesToCheck(roll);
    expect(checks.map((c) => [c.person.id, c.reason, c.candidates.map((x) => x.id)])).toEqual([
      ['b', 'title-only', []],
      ['k', 'one-name', ['mk', 'ck']],
      ['br', 'parent-of', ['r1', 'r2']],
    ]);
    expect(checks[2]!.note).toContain('The mother of Ruth');
  });
});

describe('what to call someone', () => {
  it('uses the first name, keeping a form of respect where it is part of the name', () => {
    expect(callName('Joseph Mwale')).toBe('Joseph');
    expect(callName('Sr Mirriam Mukumbi')).toBe('Mirriam');
    expect(callName('Bana Ruth')).toBe('Bana Ruth');
    expect(callName('Bana Mirriam')).toBe('Bana Mirriam');
    expect(callName('Mr Nyirongo')).toBe('Mr Nyirongo');
    expect(callName('Br Alex')).toBe('Br Alex');
    expect(callName('Kalenga')).toBe('Kalenga');
    expect(callName('Bana')).toBe('Bana');
    expect(callName('Bana', 'Bana Tina')).toBe('Bana Tina');
    expect(callName('BANA Apostle')).toBe('BANA Apostle');
  });
});
