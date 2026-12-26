import { describe, expect, it } from 'vitest';
import { byFamily, missedNote, trendOf } from '../../shared/register';

describe('the Register', () => {
  it('says whether someone is coming more, less or the same', () => {
    expect(trendOf([true, true, false])).toBeNull();
    expect(trendOf([false, false, true, true])).toBe('up');
    expect(trendOf([true, true, true, true, false, false, false, false])).toBe('down');
    expect(trendOf([true, false, true, false, true, false])).toBe('steady');
    // Odd lengths compare the oldest and newest halves, leaving out the middle week.
    expect(trendOf([false, false, true, true, true])).toBe('up');
  });

  it('groups people by family, with those without a family last', () => {
    const groups = byFamily(
      [
        { name: 'Zed Banda', familyId: 'f1' },
        { name: 'Ann Banda', familyId: 'f1' },
        { name: 'Joe', familyId: null },
        { name: 'Mo Phiri', familyId: 'f2' },
        { name: 'Lost', familyId: 'gone' },
      ],
      new Map([
        ['f1', 'Banda family'],
        ['f2', 'Acheampong family'],
      ]),
    );
    expect(groups.map((g) => g.name)).toEqual(['Acheampong family', 'Banda family', 'No family']);
    expect(groups[1]!.people.map((p) => p.name)).toEqual(['Ann Banda', 'Zed Banda']);
    expect(groups[2]!.people.map((p) => p.name)).toEqual(['Joe', 'Lost']);
  });

  it('writes the note for the visitation team', () => {
    expect(missedNote('Ann Banda', 'Sabbath Service', 3, '2026-11-15')).toBe(
      'Ann Banda has not been at the Sabbath Service for the last 3 weeks. Last came the week of 15 November. Please call or visit.',
    );
    expect(missedNote('Joe', 'Sabbath Service', 3, null)).not.toContain('Last came');
  });
});

describe('the date a week’s column stands for', () => {
  it('is the day the meeting is held, not the Sunday the week began on', async () => {
    const { meetingDay } = await import('../../shared/register');
    // The week that began on Sunday 20 December 2026.
    expect(meetingDay('2026-12-20', [6])).toBe('2026-12-26'); // Sabbath
    expect(meetingDay('2026-12-20', [3])).toBe('2026-12-23'); // midweek
    expect(meetingDay('2026-12-27', [6])).toBe('2027-01-02'); // over the year's end
    // Held on several days, or on any day: the week's start.
    expect(meetingDay('2026-12-20', [3, 6])).toBe('2026-12-20');
    expect(meetingDay('2026-12-20', [])).toBe('2026-12-20');
  });
});
