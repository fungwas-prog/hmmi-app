import { describe, expect, it } from 'vitest';
import { awayIn, awayOn, awayTimes } from '../../shared/away';
import { linkHymns } from '../../shared/hymns';

describe('away dates, read by any page', () => {
  it('reads every time away from a record, and says which covers a day or a week', () => {
    const times = awayTimes({ from: '2026-12-28', to: '2027-01-03', also: ['2027-02-10/2027-02-12', 'soon'] });
    expect(times).toEqual([
      { from: '2026-12-28', to: '2027-01-03' },
      { from: '2027-02-10', to: '2027-02-12' },
    ]);
    expect(awayOn(times, '2026-12-31')?.to).toBe('2027-01-03');
    expect(awayOn(times, '2027-01-04')).toBeUndefined();
    expect(awayOn(undefined, '2027-01-04')).toBeUndefined();
    // A week of the Register that the trip touches at either end.
    expect(awayIn(times, '2027-02-06', '2027-02-12')).toBeTruthy();
    expect(awayIn(times, '2027-01-04', '2027-01-10')).toBeUndefined();
    expect(awayTimes(undefined)).toEqual([]);
  });
});

describe('hymn numbers in a line of text', () => {
  it('finds them, with the book where one is named', () => {
    expect(linkHymns('18:05 - Song 214')).toEqual([{ text: '18:05 - ' }, { text: 'Song 214', hymn: 214 }]);
    expect(linkHymns('Opening: Hymn No. 26, then CIS 105')).toEqual([
      { text: 'Opening: ' },
      { text: 'Hymn No. 26', hymn: 26 },
      { text: ', then ' },
      { text: 'CIS 105', hymn: 105, book: 'z' },
    ]);
    expect(linkHymns('SDAH 100')[0]).toMatchObject({ hymn: 100, book: 'sdah' });
    // Not every number is a hymn.
    expect(linkHymns('Psalm 23 and 3 songs')).toEqual([{ text: 'Psalm 23 and 3 songs' }]);
  });
});

describe('what one page knows from another', () => {
  it('finds what the church owns that is like a card', async () => {
    const { ownedLike } = await import('../../shared/assets');
    const a = (name: string, condition = 'Good') => ({ id: name, name, qty: 2, condition }) as never;
    const list = [a('Speaker'), a('Plastic chairs'), a('Old speaker', 'Disposed'), a('Speaker stand', 'Needs repair')];
    expect(ownedLike('Hire speakers ×2', list).map((x: { name: string }) => x.name)).toEqual([
      'Speaker',
      'Speaker stand',
    ]);
    expect(ownedLike('Chairs for the hall', list).map((x: { name: string }) => x.name)).toEqual(['Plastic chairs']);
    expect(ownedLike('Flyers', list)).toEqual([]);
  });
  it('lists the birthdays of the next seven days, across the new year', async () => {
    const { birthdaysSoon } = await import('../../shared/messages');
    const all = [
      { id: 'a', md: '12-30' },
      { id: 'b', md: '01-02' },
      { id: 'c', md: '01-10' },
    ];
    expect(birthdaysSoon(all, '2026-12-29').map((b) => [b.id, b.date])).toEqual([
      ['a', '2026-12-30'],
      ['b', '2027-01-02'],
    ]);
  });
});
