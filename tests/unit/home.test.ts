import { describe, expect, it } from 'vitest';
import { current, fastingLine, isLastSabbath, latestNotes, programmes, sabbathLine, upcoming } from '../../shared/home';

describe('Home', () => {
  it('knows the Sabbath, its eve, and the last Sabbath of the month', () => {
    expect(sabbathLine('2026-12-12')).toBe('Happy Sabbath!');
    expect(sabbathLine('2026-12-11')).toMatch(/begins at sunset/);
    expect(sabbathLine('2026-12-14')).toBeNull();
    expect(isLastSabbath('2026-12-26')).toBe(true);
    expect(isLastSabbath('2026-12-19')).toBe(false);
    expect(fastingLine('2026-12-26')).toMatch(/^Today/);
    expect(fastingLine('2026-12-25')).toMatch(/^Tomorrow/);
    expect(fastingLine('2026-12-12')).toBeNull();
  });

  it('shows what is current or coming up', () => {
    const ev = [
      { id: 'a', date: '2026-12-01', endDate: '2026-12-01' },
      { id: 'b', date: '2026-12-10', endDate: '2026-12-14' },
      { id: 'c', date: '2026-12-20' },
      { id: 'd', date: '2027-06-01' },
    ];
    expect(upcoming(ev, '2026-12-12').map((e) => e.id)).toEqual(['b', 'c']);
    const ann = [
      { id: 1, showFrom: '2026-12-01', showUntil: '2026-12-31' },
      { id: 2, showFrom: '2026-11-29', showUntil: '2026-11-29' },
      { id: 3 },
      { id: 4, showFrom: '2026-12-20' },
    ];
    expect(current(ann, '2026-12-12').map((a) => a.id)).toEqual([1, 3]);
    const notes = [
      { date: '2026-11-28', service: 'Sabbath Service', s: 'old' },
      { date: '2026-12-05', service: 'Sabbath Service', s: 'x' },
      { date: '2026-12-11', service: 'Church Board', s: 'board' },
      { date: '2026-12-19', service: 'Sabbath Service', s: 'future' },
    ];
    expect(latestNotes(notes, '2026-12-12').map((n) => n.s)).toEqual(['board', 'x']);
    expect(latestNotes(notes, '2026-12-08').map((n) => n.s)).toEqual(['x']);
  });
});

describe('programmes on Home', () => {
  it('adds the Planner’s events, once', () => {
    const own = { id: 'e1', title: 'Crossover Night', date: '2026-12-31', startTime: null, endTime: null };
    const act = (id: string, name: string, date: string) => ({
      id,
      name,
      slug: id,
      date,
      startTime: '19:00',
      endTime: '05:00',
      planId: null,
    });
    const list = programmes(
      [own],
      [act('plan-1', 'Crossover night', '2026-12-31'), act('plan-2', 'Vigil', '2026-12-24')],
    );
    expect(list.map((p) => [p.id, p.endDate])).toEqual([
      ['e1', undefined],
      ['plan-2', '2026-12-25'],
    ]);
    // Still shown on the morning after.
    expect(upcoming(list, '2026-12-25').map((p) => p.id)).toEqual(['plan-2', 'e1']);
  });
});
