import { describe, expect, it } from 'vitest';
import { greeting, monthDay, upcomingBirthdays } from '../../shared/birthdays';

describe('birthdays', () => {
  it('keeps only the day and month', () => {
    expect(monthDay('1990-03-14')).toBe('03-14');
    expect(monthDay('')).toBeNull();
  });

  it('lists the week ahead, today first, and 29 February on the 28th in other years', () => {
    const list = [
      { personId: 'a', name: 'Ann Banda', md: '12-14' },
      { personId: 'b', name: 'Bo', md: '12-20' },
      { personId: 'c', name: 'Cy', md: '12-25' },
      { personId: 'd', name: 'Dee', md: '02-29' },
    ];
    expect(upcomingBirthdays(list, '2026-12-14').map((x) => `${x.name}:${x.inDays}`)).toEqual(['Ann Banda:0', 'Bo:6']);
    expect(upcomingBirthdays(list, '2027-02-27').map((x) => `${x.name}:${x.inDays}`)).toEqual(['Dee:1']);
    expect(greeting('Ann Banda')).toMatch(/^Happy birthday Ann! 🎂/);
  });
});
