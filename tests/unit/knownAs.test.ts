import { describe, expect, it } from 'vitest';
import { exactPeople, findPeople, knownAs, matchesName, splitKnownAs } from '../../shared/people';

describe('known as: how the church addresses someone', () => {
  it('puts the form and the name together, and back apart', () => {
    expect(knownAs('Bana', ' ruth ')).toBe('Bana Ruth');
    expect(knownAs('Mrs', 'kalenga')).toBe('Mrs Kalenga');
    expect(knownAs('Apostle', '')).toBe('Apostle');
    expect(knownAs('', 'mama tina')).toBe('Mama Tina');
    expect(splitKnownAs('Bashi Joel')).toEqual({ form: 'Bashi', with: 'Joel' });
    expect(splitKnownAs('bana ruth')).toEqual({ form: 'Bana', with: 'ruth' });
    expect(splitKnownAs('Mama Tina')).toEqual({ form: '', with: 'Mama Tina' });
    expect(splitKnownAs(null)).toEqual({ form: '', with: '' });
  });
  it('is found by either name', () => {
    const ruth = { name: 'Agnes Phiri', knownAs: 'Bana Ruth' };
    expect(matchesName(ruth, 'bana ruth')).toBe(true);
    expect(matchesName(ruth, 'agnes')).toBe(true);
    expect(matchesName({ name: 'Joel Ngwira' }, 'bana')).toBe(false);
  });
});

describe('finding someone in the address book', () => {
  const book = [
    { id: '1', name: 'Ann Banda', knownAs: 'Bana Ann', phone: '0977 123456' },
    { id: '2', name: 'Joann Phiri', knownAs: null, phone: null },
    { id: '3', name: 'Manase Mwansa', knownAs: null, phone: '0966 000111' },
    { id: '4', name: 'Manase Mwansa', knownAs: null, phone: null },
    { id: '5', name: 'Ruth Annan', knownAs: null, phone: null },
  ];
  it('lists names that start with what was typed first, then words, then the rest', () => {
    expect(findPeople(book, 'ann').map((p) => p.id)).toEqual(['1', '5', '2']);
    expect(findPeople(book, '  ANN  banda ').map((p) => p.id)).toEqual(['1']);
    expect(findPeople(book, '')).toEqual([]);
    expect(findPeople(book, 'zzz')).toEqual([]);
  });
  it('also finds by the name the church uses and by the end of a phone number', () => {
    expect(findPeople(book, 'bana').map((p) => p.id)).toEqual(['1']);
    expect(findPeople(book, '3456').map((p) => p.id)).toEqual(['1']);
    expect(findPeople(book, '12').map((p) => p.id)).toEqual([]);
  });
  it('stops at the limit, and says when a name belongs to more than one person', () => {
    expect(findPeople(book, 'a', 2)).toHaveLength(2);
    expect(exactPeople(book, 'manase  mwansa').map((p) => p.id)).toEqual(['3', '4']);
    expect(exactPeople(book, 'ann banda').map((p) => p.id)).toEqual(['1']);
    expect(exactPeople(book, 'Ann')).toEqual([]);
  });
});
