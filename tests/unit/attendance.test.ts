import { describe, expect, it } from 'vitest';
import {
  addDays,
  attendanceId,
  churchDate,
  churchTime,
  DEFAULT_MEETINGS,
  flagFor,
  heldOn,
  inAttendanceWindow,
  serviceId,
  slugify,
  weekStart,
} from '../../shared/attendance';

describe('ids', () => {
  it('makes one id per person per service', () => {
    expect(attendanceId(serviceId('2026-12-12', 'sabbath-service'), 'p1')).toBe('2026-12-12~sabbath-service_p1');
  });
  it('slugs meeting names', () => {
    expect(slugify('Youth & Pathfinders Meeting')).toBe('youth-pathfinders-meeting');
    expect(slugify('!!!')).toBe('meeting');
  });
});

describe('church time (Lusaka, UTC+2)', () => {
  it('rolls the date over at local midnight', () => {
    expect(churchDate(Date.parse('2026-12-11T21:59:00Z'))).toBe('2026-12-11');
    expect(churchDate(Date.parse('2026-12-11T22:00:00Z'))).toBe('2026-12-12');
    expect(churchTime(Date.parse('2026-12-12T07:05:00Z'))).toBe('09:05');
  });
  it('knows which meetings run on a day', () => {
    const [sabbath, midweek] = DEFAULT_MEETINGS;
    expect(heldOn(sabbath, '2026-12-12')).toBe(true);
    expect(heldOn(midweek, '2026-12-12')).toBe(false);
    expect(heldOn({ name: 'Choir', slug: 'choir', days: [] }, '2026-12-08')).toBe(true);
  });
});

describe('attendance window', () => {
  const at = (iso: string) => Date.parse(iso);
  it('opens at the start of the day before and closes at the end of the day after (Lusaka)', () => {
    expect(inAttendanceWindow('2026-12-12', at('2026-12-10T21:59:00Z'))).toBe(false);
    expect(inAttendanceWindow('2026-12-12', at('2026-12-10T22:01:00Z'))).toBe(true);
    expect(inAttendanceWindow('2026-12-12', at('2026-12-13T21:59:00Z'))).toBe(true);
    expect(inAttendanceWindow('2026-12-12', at('2026-12-13T22:01:00Z'))).toBe(false);
  });
});

describe("Version 55's colour flags", () => {
  const today = '2026-12-12'; // a Saturday; the week starts Sunday 6 December
  it('starts weeks on Sunday', () => {
    expect(weekStart(today)).toBe('2026-12-06');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('shows visitors grey whatever their attendance', () => {
    expect(flagFor(true, '2026-12-05', today)).toBe('visitor');
  });
  it('is green when present last week', () => {
    expect(flagFor(false, '2026-11-29', today)).toBe('green');
  });
  it('is orange when last present in the four weeks before that', () => {
    expect(flagFor(false, '2026-11-28', today)).toBe('orange');
    expect(flagFor(false, '2026-11-08', today)).toBe('orange');
  });
  it('is red when away longer, or never recorded', () => {
    expect(flagFor(false, '2026-11-07', today)).toBe('red');
    expect(flagFor(false, null, today)).toBe('red');
  });
});
