import { describe, expect, it } from 'vitest';
import { appRoleFor, endingSoon, termState, type RosterEntry } from '../../shared/roster';

const e = (o: Partial<RosterEntry>): RosterEntry => ({
  id: 'r',
  personId: 'p',
  deptId: 'd',
  role: 'Member',
  active: true,
  start: null,
  end: null,
  notes: null,
  ...o,
});

describe('volunteer roster', () => {
  it('knows current, upcoming and ended terms, and those ending within 30 days', () => {
    const today = '2026-12-12';
    expect(termState(e({}), today)).toBe('current');
    expect(termState(e({ start: '2027-01-01' }), today)).toBe('upcoming');
    expect(termState(e({ end: '2026-12-01' }), today)).toBe('ended');
    expect(termState(e({ active: false }), today)).toBe('ended');
    const list = [
      e({ id: 'a', end: '2027-03-01' }),
      e({ id: 'b', end: '2026-12-31' }),
      e({ id: 'c', end: '2026-12-20' }),
    ];
    expect(endingSoon(list, today).map((x) => x.id)).toEqual(['c', 'b']);
  });

  it('names the app role a department calls for', () => {
    expect(appRoleFor('Finance', 'Member')).toBe('treasurer');
    expect(appRoleFor('Church Board', 'Treasurer')).toBe('treasurer');
    expect(appRoleFor('Ushers', 'Chair')).toBe('usher');
    expect(appRoleFor('Visitation', 'Member')).toBe('care');
    expect(appRoleFor('Choir', 'Member')).toBeNull();
  });
});
