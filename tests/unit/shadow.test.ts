import { describe, expect, it } from 'vitest';
import { compareRolls } from '../../functions/src/shadow';

const m = (personId: string, state = 'present', serviceId = '2026-12-19~sabbath-service') => ({
  serviceId,
  personId,
  state,
});

describe('shadow Sabbath roll comparison', () => {
  it('matches when both apps hold the same marks', () => {
    const r = compareRolls([m('A'), m('B', 'away')], [m('B', 'away'), m('A')]);
    expect(r.match).toBe(true);
    expect(r.services[0]).toMatchObject({ v55: 2, v2: 2, matched: 2 });
  });

  it('lists who is missing on each side and who differs, per service', () => {
    const r = compareRolls(
      [m('A'), m('B'), m('C', 'away'), m('D', 'present', '2026-12-19~youth')],
      [m('A'), m('C'), m('E'), m('D', 'present', '2026-12-19~youth')],
    );
    expect(r.match).toBe(false);
    const sabbath = r.services.find((s) => s.serviceId.endsWith('sabbath-service'))!;
    expect(sabbath.onlyV55.map((x) => x.personId)).toEqual(['B']);
    expect(sabbath.onlyV2.map((x) => x.personId)).toEqual(['E']);
    expect(sabbath.differ).toEqual([{ personId: 'C', v55: 'away', v2: 'present' }]);
    expect(r.services.find((s) => s.serviceId.endsWith('youth'))!.matched).toBe(1);
  });
});
