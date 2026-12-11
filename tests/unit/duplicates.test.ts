import { describe, expect, it } from 'vitest';
import { findDuplicates, nameKey, pairKey, phoneKey, type DupCandidate } from '../../shared/duplicates';

const p = (id: string, name: string, phone: string | null = null, kind: DupCandidate['kind'] = 'visitor') => ({
  id,
  name,
  phone,
  kind,
});

describe('keys', () => {
  it('ignores case, punctuation and word order in names', () => {
    expect(nameKey('  BANDA, Grace ')).toBe(nameKey('grace banda'));
  });
  it('matches phone numbers written different ways', () => {
    expect(phoneKey('0977 000 111')).toBe(phoneKey('+260977000111'));
    expect(phoneKey('12')).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });
});

describe('findDuplicates', () => {
  it('finds the same phone with a shared name, strongest first', () => {
    const pairs = findDuplicates([
      p('a', 'Chipo Banda', '0977000111'),
      p('b', 'Chipo B.', '+260977000111'),
      p('c', 'Grace Phiri', null, 'member'),
      p('d', 'phiri grace', null, 'member'),
    ]);
    expect(pairs.map((x) => [x.key, x.reason])).toEqual([
      [pairKey('a', 'b'), 'same-phone'],
      [pairKey('c', 'd'), 'same-name'],
    ]);
  });

  it('does not pair different people who share a phone (a family phone)', () => {
    expect(findDuplicates([p('a', 'Joseph Mwale', '0977000111'), p('b', 'Ruth Tembo', '0977000111')])).toEqual([]);
  });

  it('suggests a similar name only when one of them is a visitor', () => {
    expect(findDuplicates([p('a', 'Mwila Mwansa'), p('b', 'Mwila Mwanza', null, 'member')])).toHaveLength(1);
    expect(findDuplicates([p('a', 'Mwila Mwansa', null, 'member'), p('b', 'Mwila Mwanza', null, 'member')])).toEqual(
      [],
    );
  });

  it('leaves out pairs an Elder has said are different people', () => {
    const people = [p('a', 'Chipo Banda'), p('b', 'Chipo Banda')];
    expect(findDuplicates(people, new Set([pairKey('b', 'a')]))).toEqual([]);
  });

  it('copes with a full roll quickly', () => {
    const roll = Array.from({ length: 400 }, (_, i) =>
      p(`p${i}`, `Person Number ${i}`, `0977${String(i).padStart(6, '0')}`),
    );
    const t = performance.now();
    findDuplicates(roll);
    expect(performance.now() - t).toBeLessThan(500);
  });
});
