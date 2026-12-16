import { describe, expect, it } from 'vitest';
import { knownAs, matchesName, splitKnownAs } from '../../shared/people';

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
