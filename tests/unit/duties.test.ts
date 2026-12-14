import { describe, expect, it } from 'vitest';
import { dutyList, myDuties, nextServices } from '../../shared/duties';
import { DEFAULT_MEETINGS } from '../../shared/attendance';

describe('duty rota', () => {
  it('finds today’s service, or the next one', () => {
    // 2026-12-19 is a Saturday (Sabbath); 2026-12-16 a Wednesday (midweek).
    expect(nextServices(DEFAULT_MEETINGS, '2026-12-19').map((s) => s.id)).toContain('2026-12-19~sabbath-service');
    expect(nextServices(DEFAULT_MEETINGS, '2026-12-14')[0]!.id).toBe('2026-12-16~midweek-service');
    expect(nextServices([{ name: 'Dept', slug: 'dept', days: [] }], '2026-12-14')).toEqual([]);
  });

  it('lists duties in the usual order and finds yours', () => {
    const d = { Ushers: 'Uma, Joe', Preacher: 'Apostle Phiri', Choir: 'Youth', 'Opening prayer': ' ' };
    expect(dutyList(d)).toEqual([
      ['Preacher', 'Apostle Phiri'],
      ['Ushers', 'Uma, Joe'],
      ['Choir', 'Youth'],
    ]);
    expect(myDuties(d, 'Joe Mwale')).toEqual(['Ushers']);
    expect(myDuties(d, 'Jo')).toEqual([]);
  });
});
