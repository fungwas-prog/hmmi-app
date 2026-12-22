import { describe, expect, it } from 'vitest';
import { namesIn, suggestRota, type PastRota } from '../../shared/rota';
import { afterSteps, lastAttended } from '../../shared/after';
import { guessDepartment, guessKind, DEFAULT_ROUTINE } from '../../shared/approvals';

describe('suggesting the rota', () => {
  const depts = { Ushers: ['Uma', 'Una', 'Ulu'], 'P.A System': ['Sam'], Projects: ['Pro'] };
  it('takes whoever served longest ago, as many as last time', () => {
    const past: PastRota[] = [
      { date: '2026-12-12', duties: { Ushers: 'Uma, Una', Preacher: 'Elder Phiri' } },
      { date: '2026-12-05', duties: { Ushers: 'Ulu', Preacher: 'Ps. Banda' } },
      { date: '2026-11-28', duties: { Preacher: 'Elder Phiri', 'Opening prayer': 'Uma' } },
    ];
    const r = suggestRota(past, depts);
    expect(r.Preacher).toBe('Ps. Banda');
    expect(r['Sound & media']).toBe('Sam');
    // Uma is on the opening prayer, so the ushers are the other two.
    expect(r['Opening prayer']).toBe('Uma');
    expect(r.Ushers).toBe('Ulu, Una');
    expect(r).not.toHaveProperty('Announcements');
  });
  it('leaves what is set, and starts from the department list alone', () => {
    const r = suggestRota([], depts, { Preacher: 'Una and Ben' });
    expect(r).toEqual({ Ushers: 'Uma, Ulu', 'Sound & media': 'Sam' });
    expect(suggestRota([], {})).toEqual({});
    expect(namesIn('Joe, Ann & Sandy and Bo')).toEqual(['Joe', 'Ann', 'Sandy', 'Bo']);
  });
});

describe('after a service', () => {
  const at = (serviceId: string, personId: string, state = 'present') => ({ serviceId, meeting: 'M', personId, state });
  it('finds the last service of the days just gone, the best attended', () => {
    const rows = [
      at('2026-12-19~elders-board', 'a'),
      at('2026-12-19~sabbath-service', 'a'),
      at('2026-12-19~sabbath-service', 'b'),
      at('2026-12-16~midweek', 'a'),
    ];
    expect(lastAttended(rows, '2026-12-22')?.id).toBe('2026-12-19~sabbath-service');
    expect(lastAttended(rows, '2026-12-24')).toBeNull();
    expect(lastAttended([at('2026-12-19~x', 'a', 'absent')], '2026-12-19')).toBeNull();
  });
  it('counts only those who can be written to; someone away gave a reason', () => {
    const p = (id: string, phone = true, member = true) => ({ id, phone, member });
    const people = [p('came'), p('nophone', false), p('away'), p('undone'), p('gone'), p('visitor', true, false)];
    const marks = { came: 'present', nophone: 'present', away: 'away', undone: 'absent' };
    const steps = afterSteps(marks, people, new Set(['came']), false);
    expect(steps.map((s) => [s.text, s.done])).toEqual([
      ['Write the service notes', false],
      ['Thank those who came (1 of 1 sent)', true],
      ['Check on members who missed (0 of 2 sent)', false],
    ]);
  });
});

describe('filling in a money request', () => {
  it('knows the kind of expense from the words', () => {
    const kind = (p: string) => guessKind(p, DEFAULT_ROUTINE);
    expect(kind('Fuel for the bus')).toBe('Fuel');
    expect(kind('Fuel for the genset')).toBe('Fuel');
    expect(kind('Bus fare for the visitors')).toBe('Transport refund');
    expect(kind('Handy Andy and soap')).toBe('Cleaning materials');
    expect(kind('Internet bundles')).toBe('Airtime and data');
    expect(kind('Paint for the hall')).toBe('');
    // A repair, or two kinds at once, is for the person to say.
    expect(kind('Repair the bus')).toBe('');
    expect(kind('Fuel and stationery')).toBe('');
    expect(guessKind('Fuel', ['Stationery'])).toBe('');
  });
  it('knows the department when it is named, or when they have just one', () => {
    const all = ['Choir', 'Ushers', 'P.A System'];
    expect(guessDepartment('Choir robes', all, ['Ushers'])).toBe('Choir');
    expect(guessDepartment('Badge for an usher', all, [])).toBe('Ushers');
    expect(guessDepartment('Candles', all, ['Ushers'])).toBe('Ushers');
    expect(guessDepartment('Candles', all, ['Ushers', 'Choir'])).toBe('');
  });
});
