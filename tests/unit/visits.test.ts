import { describe, expect, it } from 'vitest';
import { whoToVisit } from '../../shared/visits';

const today = '2026-12-12';
const people = [
  { id: 'ann', name: 'Ann', kind: 'member' as const, status: 'active' },
  { id: 'bo', name: 'Bo', kind: 'member' as const, status: 'active' },
  { id: 'cy', name: 'Cy', kind: 'member' as const, status: 'active' },
  { id: 'dee', name: 'Dee', kind: 'visitor' as const, status: 'active' },
  { id: 'old', name: 'Old', kind: 'member' as const, status: 'active' },
  { id: 'eve', name: 'Eve', kind: 'member' as const, status: 'transferred' },
];
const marks = [
  { personId: 'ann', date: '2026-12-05', state: 'present' },
  { personId: 'bo', date: '2026-11-07', state: 'present' }, // 5 weeks ago
  { personId: 'cy', date: '2026-12-05', state: 'away', reason: 'Sick' },
  { personId: 'cy', date: '2026-11-28', state: 'present' },
  { personId: 'dee', date: '2026-12-05', state: 'present' }, // first visit last week
  { personId: 'old', date: '2026-01-10', state: 'present' }, // gone for most of the year
  { personId: 'eve', date: '2026-10-03', state: 'present' },
];

describe('who to visit', () => {
  it('lists requests, the sick, new visitors and members drifting away, with the reason', () => {
    const list = whoToVisit(people, marks, [{ id: 'r1', personId: 'ann', name: 'Ann' }], new Set(), today);
    expect(list.map((v) => `${v.name}: ${v.reason}`)).toEqual([
      'Ann: Asked for a visit',
      'Cy: Reported sick',
      'Dee: First-time visitor',
      'Bo: Not seen for 5 weeks',
    ]);
    expect(list[0]!.requestId).toBe('r1');
  });

  it('leaves out anyone with a visit already planned', () => {
    const list = whoToVisit(people, marks, [], new Set(['bo', 'cy']), today);
    expect(list.map((v) => v.name)).toEqual(['Dee']);
  });
});
