import { describe, expect, it } from 'vitest';
import { serviceFix, serviceNear, serviceOn, takesAttendance } from '../../shared/attendance';
import { serviceFor } from '../../src/screens/finance/remember';

// As on the church's list: the midweek service first, Communion on some Saturdays only.
const M = [
  { name: 'Midweek Service', days: [3] },
  { name: 'Holy Communion', days: [6], label: '1st' },
  { name: 'Sabbath Service', days: [6] },
  { name: 'Choir', days: [] },
];

describe('the service on or near a date', () => {
  it('finds the weekly service on its day, and none on the others', () => {
    expect(serviceOn(M, '2026-12-19')?.name).toBe('Sabbath Service');
    expect(serviceOn(M, '2026-12-22')).toBeNull();
  });
  it('finds the next and the last one from a Tuesday', () => {
    expect(serviceNear(M, '2026-12-22', 1)).toMatchObject({ date: '2026-12-23', meeting: { name: 'Midweek Service' } });
    expect(serviceNear(M, '2026-12-22', -1)).toMatchObject({
      date: '2026-12-19',
      meeting: { name: 'Sabbath Service' },
    });
    expect(serviceNear([{ days: [] }], '2026-12-22', 1)).toBeNull();
  });
  it('knows which meetings have a Check-In, the Admin’s choice first', () => {
    expect(takesAttendance({ name: 'Radio Programme (Sol Radio)' })).toBe(false);
    expect(takesAttendance({ name: 'Personal prayer & counselling' })).toBe(false);
    expect(takesAttendance({ name: 'Sabbath Service' })).toBe(true);
    expect(takesAttendance({ name: 'Radio Programme', attendance: true })).toBe(true);
    expect(takesAttendance({ name: 'Choir Meeting', attendance: false })).toBe(false);
  });
  it('never takes the radio programme for the service of a collection', () => {
    expect(serviceFor([...M, { name: 'Radio Programme', days: [2] }], '2026-12-22')).toBe('Sabbath Service');
  });
  it('puts right a service that is not held that day, and leaves the rest', () => {
    expect(serviceFix(M, 'Midweek Service', '2026-12-19')).toBe('Sabbath Service');
    expect(serviceFix(M, 'Sabbath Service', '2026-12-19')).toBeNull();
    expect(serviceFix(M, 'Holy Communion', '2026-12-19')).toBeNull();
    expect(serviceFix(M, 'Choir', '2026-12-19')).toBeNull();
    // No service that day: a Sabbath collection written down on Monday stays as it is.
    expect(serviceFix(M, 'Sabbath Service', '2026-12-21')).toBeNull();
  });
  it('gives a collection the service of its own date, not of the day it is typed in', () => {
    expect(serviceFor(M, '2026-12-19')).toBe('Sabbath Service');
    expect(serviceFor(M, '2026-12-23')).toBe('Midweek Service');
    expect(serviceFor(M, '2026-12-21')).toBe('Sabbath Service');
  });
});
